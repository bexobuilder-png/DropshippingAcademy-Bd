import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  LOCAL_WAITLIST_ENTRIES_KEY,
  WaitlistDbRow,
  normalizeOtpDigits,
  translateSupabaseAuthError,
  verifySupabaseEmailOtp,
} from './waitlist';
import { readLocalEnrollments } from './enrollments';

export const USER_SESSION_KEY = 'da_user_session_v2';
export const AUTH_SESSION_EVENT = 'da-auth-session-updated';
const TEMP_OTP_STORE_KEY = 'da_temp_quick_otp_v2';

export interface Certificate {
  id: string;
  title: string;
  issuedAt: string;
  downloadUrl: string;
}

export interface UserSession {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  whatsapp?: string;
  district?: string;
  status: 'pending' | 'approved' | 'rejected' | 'contacted';
  registeredAt: string;
  profilePic?: string;
  certificates?: Certificate[];
}

/**
 * Updates the current user session fields.
 */
export function updateUserProfile(updates: Partial<UserSession>): void {
  const current = getCurrentUserSession();
  if (current) {
    const updated = { ...current, ...updates };
    setCurrentUserSession(updated);
  }
}

/**

 * Normalizes Bangladesh phone numbers into canonical '01XXXXXXXXX' format:
 * - Converts Bangla digits (০-৯) to Western digits (0-9)
 * - Strips all non-digit characters (spaces, dashes, parens, +)
 * - Treats 01XXXXXXXXX, 8801XXXXXXXXX, and +8801XXXXXXXXX as the same canonical number.
 */
export function normalizeBdPhone(raw: string): string {
  if (!raw) return '';
  const banglaDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  let clean = raw.trim();
  for (let i = 0; i < 10; i++) {
    clean = clean.split(banglaDigits[i]).join(String(i));
  }
  clean = clean.replace(/\D/g, '');
  if (clean.startsWith('880')) {
    clean = clean.slice(2);
  } else if (clean.length === 10 && clean.startsWith('1')) {
    clean = '0' + clean;
  }
  return clean;
}

/**
 * Normalizes an email address (trims and converts to lowercase).
 */
export function normalizeEmail(raw: string): string {
  if (!raw) return '';
  return raw.trim().toLowerCase();
}

/**
 * Produces a privacy-safe masked email hint, e.g. "rohit007jsr@gmail.com" -> "ro***@gmail.com".
 */
export function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '***';
  const [localPart, domain] = email.split('@');
  if (localPart.length <= 2) {
    return `${localPart.charAt(0)}***@${domain}`;
  }
  return `${localPart.slice(0, 2)}***@${domain}`;
}

/**
 * Retrieves the currently active user session from persistent storage.
 */
export function getCurrentUserSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(USER_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UserSession;
  } catch {
    return null;
  }
}

/**
 * Saves or updates the user session in persistent storage and notifies listeners.
 */
export function setCurrentUserSession(session: UserSession): void {
  try {
    localStorage.setItem(USER_SESSION_KEY, JSON.stringify(session));
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT, { detail: session }));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Explicit user sign-out: clears persistent session and signs out of Supabase Auth.
 */
export async function clearUserSession(): Promise<void> {
  try {
    localStorage.removeItem(USER_SESSION_KEY);
    sessionStorage.removeItem(TEMP_OTP_STORE_KEY);
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT, { detail: null }));
  } catch {
    // Ignore
  }

  if (isSupabaseConfigured) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore
    }
  }
}

/**
 * Refreshes user registration status in real-time from the backend or local storage.
 * Returns the fresh session or null if no active session exists.
 */
export async function refreshUserStatus(): Promise<UserSession | null> {
  const current = getCurrentUserSession();
  if (!current) return null;

  // 1. Try Supabase Security Definer RPC first (bypasses RLS restrictions safely)
  if (isSupabaseConfigured) {
    try {
      const lookupIdentifier = current.email || current.phone;
      const { data, error } = await supabase.rpc('request_quick_login_otp', {
        p_identifier: lookupIdentifier,
      });

      if (!error && data?.success) {
        const updated: UserSession = {
          ...current,
          firstName: data.first_name || current.firstName,
          lastName: data.last_name || current.lastName,
          status: data.status || current.status,
          phone: data.phone || current.phone,
          whatsapp: data.whatsapp || current.whatsapp,
        };
        setCurrentUserSession(updated);
        return updated;
      }
    } catch {
      // Fall through to direct query or local
    }
  }

  if (!isSupabaseConfigured) {
    return current;
  }

  return current;
}

/**
 * Subscribes to real-time auth session updates (across tabs or internal state changes).
 */
export function subscribeToAuthSession(
  callback: (session: UserSession | null) => void
): () => void {
  const handler = () => {
    callback(getCurrentUserSession());
  };

  window.addEventListener(AUTH_SESSION_EVENT, handler);
  window.addEventListener('storage', (e) => {
    if (e.key === USER_SESSION_KEY) {
      callback(getCurrentUserSession());
    }
  });

  return () => {
    window.removeEventListener(AUTH_SESSION_EVENT, handler);
  };
}

/**
 * Sends a 6-digit OTP for quick sign-in:
 * - User can enter either phone or email.
 * - Normalizes before lookup (canonical phone 01XXXXXXXXX, trimmed lowercase email).
 * - Finds the profile in public.waitlist via Security Definer RPC.
 * - If phone matched, finds the email saved on that profile and sends the OTP to that email.
 * - Shows a masked hint ("Code sent to ro***@gmail.com").
 * - If profile has no email, shows a clear message asking to contact support, NOT "not registered".
 * - If not found, shows "No registration record found for this phone number or email, please register first."
 * - Rate limiting: max 5 requests per hour. OTP expires in 10 minutes.
 */
async function lookupProfileInEnrollments(
  normalizedId: string,
  isEmail: boolean
): Promise<{
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  whatsapp?: string;
  district?: string;
  status: 'pending' | 'approved' | 'rejected' | 'contacted';
  created_at: string;
} | null> {
  // 1. Check Supabase course_enrollments if configured
  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase
        .from('course_enrollments')
        .select('id, student_name, student_email, student_phone, district, status, created_at')
        .order('created_at', { ascending: false })
        .limit(200);

      if (Array.isArray(data)) {
        const match = data.find((row: any) => {
          if (isEmail) {
            return normalizeEmail(row.student_email || '') === normalizedId;
          }
          return normalizeBdPhone(row.student_phone || '') === normalizedId;
        });
        if (match && match.student_email) {
          const parts = String(match.student_name || 'Student').trim().split(/\s+/);
          return {
            id: match.id,
            email: normalizeEmail(match.student_email),
            first_name: parts[0] || 'Student',
            last_name: parts.slice(1).join(' '),
            phone: match.student_phone || '',
            district: match.district || undefined,
            status: (match.status as any) || 'pending',
            created_at: match.created_at || new Date().toISOString(),
          };
        }
      }
    } catch {
      // Ignore if course_enrollments table does not exist yet
    }
  }

  // 2. Check local enrollments fallback
  const localEnrollments = readLocalEnrollments();
  const localMatch = localEnrollments.find((e) => {
    if (isEmail) {
      return normalizeEmail(e.studentEmail || '') === normalizedId;
    }
    return normalizeBdPhone(e.studentPhone || '') === normalizedId;
  });

  if (localMatch && localMatch.studentEmail) {
    const parts = String(localMatch.studentName || 'Student').trim().split(/\s+/);
    return {
      id: localMatch.id,
      email: normalizeEmail(localMatch.studentEmail),
      first_name: parts[0] || 'Student',
      last_name: parts.slice(1).join(' '),
      phone: localMatch.studentPhone || '',
      district: localMatch.district,
      status: (localMatch.status as any) || 'pending',
      created_at: localMatch.createdAt || new Date().toISOString(),
    };
  }

  return null;
}

export async function sendQuickLoginOtp(identifier: string): Promise<{
  success: boolean;
  isRegistered: boolean;
  maskedEmail?: string;
  targetEmail?: string;
  error?: string;
  code?: 'not_found' | 'no_email' | 'rate_limited' | 'invalid_input' | 'error';
}> {
  const raw = identifier.trim();
  if (!raw) {
    return {
      success: false,
      isRegistered: false,
      code: 'invalid_input',
      error: 'অনুগ্রহ করে একটি সঠিক ফোন নম্বর অথবা ইমেইল লিখুন।',
    };
  }

  const isEmail = raw.includes('@');
  const normalizedId = isEmail ? normalizeEmail(raw) : normalizeBdPhone(raw);

  if (!isSupabaseConfigured) {
    return {
      success: false,
      isRegistered: false,
      code: 'error',
      error: 'ডাটাবেস সার্ভিস কনফিগার করা নেই। এই মুহূর্তে লগইন OTP পাঠানো যাচ্ছে না।',
    };
  }

  let matchedUserData: any = null;

  // 1. Try Supabase Security Definer RPC (`request_quick_login_otp`)
  try {
    const { data, error } = await supabase.rpc('request_quick_login_otp', {
      p_identifier: normalizedId,
    });

    if (!error && data) {
      if (data.success && data.email) {
        matchedUserData = data;
      } else if (data.code === 'no_email') {
        return {
          success: false,
          isRegistered: true,
          code: 'no_email',
          error: 'আপনার অ্যাকাউন্টে কোনো ইমেইল যুক্ত নেই। অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।',
        };
      } else if (data.code === 'rate_limited') {
        return {
          success: false,
          isRegistered: true,
          code: 'rate_limited',
          error: 'অনেক বেশি ভেরিফিকেশন কোডের চেষ্টা করা হয়েছে। অনুগ্রহ করে ১ ঘণ্টা অপেক্ষা করুন অথবা সাপোর্টে যোগাযোগ করুন।',
        };
      }
    }
  } catch {
    // Fall through to enrollment lookup
  }

  // 2. Fallback: Check `course_enrollments` (Waitlist RPC might not include course-only registrants)
  if (!matchedUserData) {
    matchedUserData = await lookupProfileInEnrollments(normalizedId, isEmail);
  }

  // 3. If user typed an email address directly, still allow OTP login if their email exists in Supabase Auth
  if (!matchedUserData && !isEmail) {
    return {
      success: false,
      isRegistered: false,
      code: 'not_found',
      error: 'এই ফোন নম্বরে কোনো রেজিস্ট্রেশন রেকর্ড পাওয়া যায়নি। অনুগ্রহ করে আপনার ইমেইল দিন অথবা প্রথমে রেজিস্ট্রেশন করুন।',
    };
  }

  const userEmail = matchedUserData?.email || (isEmail ? normalizedId : '');
  if (!userEmail) {
    return {
      success: false,
      isRegistered: false,
      code: 'not_found',
      error: 'এই ফোন নম্বর বা ইমেইলে কোনো রেজিস্ট্রেশন রেকর্ড পাওয়া যায়নি। অনুগ্রহ করে প্রথমে রেজিস্ট্রেশন করুন।',
    };
  }

  const masked = matchedUserData?.masked_email || maskEmail(userEmail);

  try {
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: userEmail,
      options: { shouldCreateUser: true },
    });

    if (otpError) {
      return {
        success: false,
        isRegistered: true,
        error: translateSupabaseAuthError(otpError.message),
      };
    }

    sessionStorage.setItem(
      TEMP_OTP_STORE_KEY,
      JSON.stringify({
        identifier: normalizedId,
        email: userEmail,
        maskedEmail: masked,
        userData: matchedUserData || { email: userEmail, first_name: 'Student', last_name: '', status: 'pending' },
        expiresAt: Date.now() + 10 * 60 * 1000,
      })
    );

    return {
      success: true,
      isRegistered: true,
      maskedEmail: masked,
      targetEmail: userEmail,
    };
  } catch (err: any) {
    return {
      success: false,
      isRegistered: true,
      error: translateSupabaseAuthError(err?.message || 'Failed to fetch'),
    };
  }
}

/**
 * Verifies the 6-digit OTP and establishes a persistent user session across browser refreshes.
 */
export async function verifyQuickLoginOtp(
  identifier: string,
  token: string,
  explicitEmail?: string
): Promise<{ success: boolean; session?: UserSession; error?: string }> {
  const cleanToken = normalizeOtpDigits(token);
  if (cleanToken.length !== 6) {
    return { success: false, error: 'অনুগ্রহ করে সঠিক ৬-ডিজিটের ভেরিফিকেশন কোড লিখুন।' };
  }

  let tempState: {
    identifier: string;
    email: string;
    maskedEmail: string;
    userData: any;
    otp?: string;
    expiresAt: number;
  } | null = null;

  try {
    const raw = sessionStorage.getItem(TEMP_OTP_STORE_KEY);
    if (raw) {
      tempState = JSON.parse(raw);
    }
  } catch {
    // Ignore
  }

  if (tempState && Date.now() > tempState.expiresAt) {
    return {
      success: false,
      error: 'ভেরিফিকেশন কোডের মেয়াদ শেষ হয়ে গেছে (১০ মিনিট)। অনুগ্রহ করে নতুন কোডের অনুরোধ করুন।',
    };
  }

  let targetEmail =
    (explicitEmail ? normalizeEmail(explicitEmail) : '') ||
    tempState?.email ||
    (identifier.includes('@') ? normalizeEmail(identifier) : '');

  if (!targetEmail && identifier.trim()) {
    const fallbackMatch = await lookupProfileInEnrollments(normalizeBdPhone(identifier), false);
    if (fallbackMatch?.email) {
      targetEmail = fallbackMatch.email;
    }
  }

  if (!targetEmail) {
    return {
      success: false,
      error: 'ইমেইল ঠিকানা পাওয়া যায়নি। অনুগ্রহ করে পুনরায় কোড পাঠান।',
    };
  }

  const verifyRes = await verifySupabaseEmailOtp(targetEmail, cleanToken);
  if (!verifyRes.success) {
    return {
      success: false,
      error: verifyRes.error || 'ভুল বা মেয়াদোত্তীর্ণ ভেরিফিকেশন কোড। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
    };
  }

  // Build and persist user session
  const u = tempState?.userData;
  const session: UserSession = {
    id: u?.id || u?.user_id || verifyRes.userId || `user-${Date.now()}`,
    firstName: u?.first_name || 'Student',
    lastName: u?.last_name || '',
    email: targetEmail || u?.email || '',
    phone: u?.phone || '',
    whatsapp: u?.whatsapp || '',
    district: u?.district || undefined,
    status: u?.status || 'pending',
    registeredAt: u?.created_at || new Date().toISOString(),
  };

  // Persist session across refreshes and browser restarts until user taps Sign out
  setCurrentUserSession(session);

  try {
    sessionStorage.removeItem(TEMP_OTP_STORE_KEY);
  } catch {
    // Ignore
  }

  return { success: true, session };
}

/**
 * Resolves a complete UserSession from waitlist, course_enrollments, or Supabase user metadata.
 */
async function resolveUserSessionFromSupabase(
  authUser: { id: string; email?: string; created_at?: string; user_metadata?: Record<string, any> } | null | undefined,
  fallbackEmail: string,
  persistSession = true
): Promise<UserSession> {
  const cleanEmail = normalizeEmail(authUser?.email || fallbackEmail);
  let matchedProfile: {
    id: string;
    first_name: string;
    last_name: string;
    phone: string;
    whatsapp?: string;
    district?: string;
    status: 'pending' | 'approved' | 'rejected' | 'contacted';
    created_at: string;
  } | null = null;

  if (isSupabaseConfigured && cleanEmail) {
    try {
      const { data: wlRow } = await supabase
        .from('waitlist')
        .select('id, first_name, last_name, phone, whatsapp, status, created_at')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (wlRow) {
        matchedProfile = {
          id: wlRow.id,
          first_name: wlRow.first_name || 'Student',
          last_name: wlRow.last_name || '',
          phone: wlRow.phone || '',
          whatsapp: wlRow.whatsapp || '',
          status: (wlRow.status as any) || 'pending',
          created_at: wlRow.created_at || new Date().toISOString(),
        };
      }
    } catch {
      // Ignore if waitlist lookup blocked or empty
    }
  }

  if (!matchedProfile && cleanEmail) {
    const enrMatch = await lookupProfileInEnrollments(cleanEmail, true);
    if (enrMatch) {
      matchedProfile = {
        id: enrMatch.id,
        first_name: enrMatch.first_name,
        last_name: enrMatch.last_name,
        phone: enrMatch.phone,
        whatsapp: enrMatch.whatsapp,
        district: enrMatch.district,
        status: enrMatch.status,
        created_at: enrMatch.created_at,
      };
    }
  }

  const meta = authUser?.user_metadata || {};
  const metaFullName = String(meta.full_name || '').trim();
  const metaParts = metaFullName ? metaFullName.split(/\s+/) : [];

  const session: UserSession = {
    id: matchedProfile?.id || authUser?.id || `user-${Date.now()}`,
    firstName: matchedProfile?.first_name || metaParts[0] || cleanEmail.split('@')[0] || 'Student',
    lastName: matchedProfile?.last_name || metaParts.slice(1).join(' ') || '',
    email: cleanEmail,
    phone: matchedProfile?.phone || String(meta.phone || ''),
    whatsapp: matchedProfile?.whatsapp || String(meta.phone || ''),
    district: matchedProfile?.district || (meta.district ? String(meta.district) : undefined),
    status: matchedProfile?.status || 'pending',
    registeredAt: matchedProfile?.created_at || authUser?.created_at || new Date().toISOString(),
  };

  if (persistSession) {
    setCurrentUserSession(session);
  }
  return session;
}

/**
 * Sets the user's real Supabase Auth password immediately after email OTP verification.
 */
export async function setAccountPasswordAfterVerification(
  password: string,
  metadata?: { full_name?: string; phone?: string; district?: string }
): Promise<{ success: boolean; error?: string }> {
  if (!password || password.length < 6) {
    return {
      success: false,
      error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
    };
  }

  if (!isSupabaseConfigured) {
    return {
      success: false,
      error: 'ডাটাবেস সার্ভিস কনফিগার করা নেই।',
    };
  }

  try {
    const { error } = await supabase.auth.updateUser({
      password,
      data: metadata,
    });

    if (error) {
      const msg = error.message.toLowerCase();
      // If user re-registered with the exact same password after proving OTP ownership, allow continuation
      if (msg.includes('different from the old password') || msg.includes('same password')) {
        return { success: true };
      }
      return {
        success: false,
        error: translateSupabaseAuthError(error.message),
      };
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: translateSupabaseAuthError(err?.message || 'Failed to fetch'),
    };
  }
}

/**
 * Real Email + Password Login via Supabase Auth (`signInWithPassword`).
 */
export async function loginWithEmailPassword(
  email: string,
  password: string
): Promise<{ success: boolean; session?: UserSession; error?: string }> {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      success: false,
      error: 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা লিখুন।',
    };
  }

  if (!password) {
    return {
      success: false,
      error: 'অনুগ্রহ করে আপনার পাসওয়ার্ড লিখুন।',
    };
  }

  if (!isSupabaseConfigured) {
    return {
      success: false,
      error: 'ডাটাবেস সার্ভিস কনফিগার করা নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।',
    };
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data.user) {
      return {
        success: false,
        error: translateSupabaseAuthError(error?.message || 'Invalid login credentials'),
      };
    }

    const session = await resolveUserSessionFromSupabase(data.user, cleanEmail);
    return { success: true, session };
  } catch (err: any) {
    return {
      success: false,
      error: translateSupabaseAuthError(err?.message || 'Failed to fetch'),
    };
  }
}

/**
 * Forgot Password Step 1: Send 6-digit verification code to existing user's Gmail.
 */
export async function sendForgotPasswordEmailOtp(
  email: string
): Promise<{ success: boolean; maskedEmail?: string; error?: string }> {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      success: false,
      error: 'অনুগ্রহ করে সঠিক জিমেইল / ইমেইল ঠিকানা লিখুন।',
    };
  }

  if (!isSupabaseConfigured) {
    return {
      success: false,
      error: 'ডাটাবেস সার্ভিস কনফিগার করা নেই।',
    };
  }

  try {
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: false,
      },
    });

    if (error) {
      return {
        success: false,
        error: translateSupabaseAuthError(error.message),
      };
    }

    return {
      success: true,
      maskedEmail: maskEmail(cleanEmail),
    };
  } catch (err: any) {
    return {
      success: false,
      error: translateSupabaseAuthError(err?.message || 'Failed to fetch'),
    };
  }
}

/**
 * Forgot Password Step 2: Verify the 6-digit Gmail OTP code.
 */
export async function verifyForgotPasswordOtp(
  email: string,
  token: string
): Promise<{ success: boolean; error?: string }> {
  const cleanEmail = normalizeEmail(email);
  const cleanToken = normalizeOtpDigits(token);

  if (cleanToken.length !== 6) {
    return {
      success: false,
      error: 'অনুগ্রহ করে সঠিক ৬-ডিজিটের ভেরিফিকেশন কোড লিখুন।',
    };
  }

  return verifySupabaseEmailOtp(cleanEmail, cleanToken);
}

/**
 * Forgot Password Step 3: Update the verified user's password in Supabase Auth.
 */
export async function completeForgotPasswordReset(
  email: string,
  newPassword: string
): Promise<{ success: boolean; session?: UserSession; error?: string }> {
  if (!newPassword || newPassword.length < 6) {
    return {
      success: false,
      error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
    };
  }

  if (!isSupabaseConfigured) {
    return {
      success: false,
      error: 'ডাটাবেস সার্ভিস কনফিগার করা নেই।',
    };
  }

  try {
    const { data, error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error || !data.user) {
      return {
        success: false,
        error: translateSupabaseAuthError(error?.message),
      };
    }

    const session = await resolveUserSessionFromSupabase(data.user, email, false);
    return { success: true, session };
  } catch (err: any) {
    return {
      success: false,
      error: translateSupabaseAuthError(err?.message || 'Failed to fetch'),
    };
  }
}

