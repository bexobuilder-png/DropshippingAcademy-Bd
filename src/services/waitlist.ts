import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  waitlistStep1Schema,
  validateWhatsAppNumberFormat,
  type WaitlistFormValues,
} from '../schemas/waitlist';
import { setCurrentUserSession } from './auth';

const DRAFT_STORAGE_KEY = 'da_waitlist_draft_v1';
const CONFIRMED_STORAGE_KEY = 'da_waitlist_confirmed_v1';
const HERO_EMAIL_PREFILL_KEY = 'da_hero_email_prefill_v1';
export const LOCAL_WAITLIST_ENTRIES_KEY = 'da_local_waitlist_entries_v1';

export interface ServerValidationResult {
  success: boolean;
  normalized?: WaitlistFormValues;
  fieldErrors?: Partial<Record<keyof WaitlistFormValues, string>>;
  error?: string;
}

/**
 * Validates the registration form payload on the server (`/api/validate-registration`)
 * using libphonenumber-js and Zod when the form is submitted.
 */
export async function validateRegistrationOnServer(
  formData: WaitlistFormValues
): Promise<ServerValidationResult> {
  try {
    const response = await fetch('/api/validate-registration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formData),
    });

    const data = (await response.json()) as ServerValidationResult;
    if (!response.ok || !data.success) {
      return {
        success: false,
        fieldErrors: data.fieldErrors,
        error: data.error,
      };
    }

    return {
      success: true,
      normalized: data.normalized || formData,
    };
  } catch {
    // Fallback if server route is unreachable in static-only preview
    const phoneCheck = validateWhatsAppNumberFormat(formData.phone, 'BD');
    const effectiveWa = formData.sameAsPhone ? formData.phone : formData.whatsapp;
    const waCheck = validateWhatsAppNumberFormat(effectiveWa, 'BD');
    const candidate: WaitlistFormValues = {
      ...formData,
      phone: phoneCheck.isValid ? phoneCheck.e164 : formData.phone,
      whatsapp: waCheck.isValid ? waCheck.e164 : effectiveWa,
    };
    const parsed = waitlistStep1Schema.safeParse(candidate);
    if (!parsed.success) {
      const fieldErrors: Partial<Record<keyof WaitlistFormValues, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof WaitlistFormValues | undefined;
        if (key && !fieldErrors[key]) {
          fieldErrors[key] = issue.message;
        }
      }
      return {
        success: false,
        fieldErrors,
        error: 'Please check the highlighted registration fields and try again.',
      };
    }
    return {
      success: true,
      normalized: parsed.data,
    };
  }
}

export interface WaitlistDbRow {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  phone: string;
  whatsapp: string;
  email: string;
  consent_accepted: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'contacted';
  created_at: string;
  course_id?: string;
  course_title?: string;
  course_fee?: number;
  promo_code?: string;
  discount_amount?: number;
  final_fee?: number;
  enrolled_at?: string;
}

export function appendLocalWaitlistEntry(formData: WaitlistFormValues): void {
  // No-op in production
}

export interface ConfirmedWaitlistRecord {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  whatsapp: string;
  whatsappConfirmedByUser?: boolean;
  dateOfBirth: string;
  alreadyOnWaitlist: boolean;
  confirmedAt: string;
  selectedCourseId?: string;
  selectedCourseTitle?: string;
  selectedCourseCategory?: string;
  courseFee?: number;
  promoCode?: string;
  discountAmount?: number;
  finalFee?: number;
  enrolledAt?: string;
}

export function saveHeroEmailPrefill(email: string): void {
  try {
    sessionStorage.setItem(HERO_EMAIL_PREFILL_KEY, email.trim());
  } catch {
    // Ignore
  }
}

export function consumeHeroEmailPrefill(): string {
  try {
    const email = sessionStorage.getItem(HERO_EMAIL_PREFILL_KEY) || '';
    sessionStorage.removeItem(HERO_EMAIL_PREFILL_KEY);
    return email;
  } catch {
    return '';
  }
}

export function saveWaitlistDraft(data: WaitlistFormValues): void {
  try {
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

export function loadWaitlistDraft(): WaitlistFormValues | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WaitlistFormValues;
  } catch {
    return null;
  }
}

export function clearWaitlistDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function saveConfirmedWaitlist(record: ConfirmedWaitlistRecord): void {
  try {
    sessionStorage.setItem(CONFIRMED_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore
  }
}

export function loadConfirmedWaitlist(): ConfirmedWaitlistRecord | null {
  try {
    const raw = sessionStorage.getItem(CONFIRMED_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as ConfirmedWaitlistRecord;
    return null;
  } catch {
    return null;
  }
}

export interface OtpDispatchResult {
  success: boolean;
  error?: string;
  isRateLimited?: boolean;
  demoMode?: boolean;
}

export function normalizeOtpDigits(raw: string): string {
  if (!raw) return '';
  const banglaDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  let out = raw.trim();
  for (let i = 0; i < 10; i++) {
    out = out.split(banglaDigits[i]).join(String(i));
  }
  return out.replace(/\D/g, '');
}

export function translateSupabaseAuthError(rawMessage?: string): string {
  const msg = (rawMessage || '').toLowerCase();
  if (!msg) return 'সার্ভারে একটি ত্রুটি হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('load failed')) {
    return 'সার্ভারে (Supabase) সংযোগ করা যাচ্ছে না। অনুগ্রহ করে ইন্টারনেট সংযোগ ও Supabase প্রজেক্ট চালু আছে কিনা পরীক্ষা করুন।';
  }
  if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) {
    return 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে সঠিক তথ্য দিন অথবা "পাসওয়ার্ড ভুলে গেছেন?" ব্যবহার করুন।';
  }
  if (msg.includes('different from the old password') || msg.includes('same password')) {
    return 'নতুন পাসওয়ার্ডটি আপনার আগের পাসওয়ার্ড থেকে আলাদা হতে হবে।';
  }
  if (msg.includes('password should be at least') || msg.includes('weak_password') || msg.includes('weak password')) {
    return 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।';
  }
  if (msg.includes('email not confirmed')) {
    return 'আপনার ইমেইল এখনো ভেরিফাই করা হয়নি। অনুগ্রহ করে Gmail কোড দিয়ে ভেরিফাই করুন।';
  }
  if (msg.includes('rate limit') || msg.includes('too many') || msg.includes('once every') || msg.includes('security purposes')) {
    return 'অল্প সময়ের মধ্যে অনেকবার অনুরোধ করা হয়েছে। অনুগ্রহ করে ১ মিনিট অপেক্ষা করে আবার চেষ্টা করুন।';
  }
  if (msg.includes('expired')) {
    return 'ভেরিফিকেশন কোডের মেয়াদ শেষ হয়ে গেছে অথবা কোডটি ইতিমধ্যে ব্যবহৃত হয়েছে। অনুগ্রহ করে “আবার কোড পাঠান” এ ক্লিক করুন।';
  }
  if (msg.includes('invalid') || msg.includes('token')) {
    return 'প্রদত্ত ৬-ডিজিটের কোডটি সঠিক নয় বা মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে সর্বশেষ প্রাপ্ত কোডটি দিন।';
  }
  if (msg.includes('signups not allowed')) {
    return 'এই ইমেইলে কোনো নিবন্ধিত অ্যাকাউন্ট পাওয়া যায়নি। অনুগ্রহ করে প্রথমে রেজিস্ট্রেশন করুন।';
  }
  return rawMessage || 'ভেরিফিকেশন প্রক্রিয়ায় একটি ত্রুটি হয়েছে।';
}

export async function verifySupabaseEmailOtp(
  email: string,
  rawToken: string
): Promise<{ success: boolean; userId?: string; error?: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanToken = normalizeOtpDigits(rawToken);

  if (cleanToken.length !== 6) {
    return {
      success: false,
      error: 'অনুগ্রহ করে সঠিক ৬-ডিজিটের ভেরিফিকেশন কোড লিখুন।',
    };
  }

  if (!isSupabaseConfigured) {
    return {
      success: false,
      error: 'ডাটাবেস সার্ভিস কনফিগার করা নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।',
    };
  }

  try {
    const { data, error } = await supabase.auth.verifyOtp({
      email: normalizedEmail,
      token: cleanToken,
      type: 'email',
    });

    const userId = data?.session?.user?.id || data?.user?.id;
    if (!error && userId) {
      return { success: true, userId };
    }

    // Fallback for projects configured with magiclink/signup/recovery OTP templates
    const errLower = (error?.message || '').toLowerCase();
    if (!errLower.includes('failed to fetch') && !errLower.includes('rate limit')) {
      for (const fallbackType of ['magiclink', 'signup', 'recovery'] as const) {
        const retry = await supabase.auth.verifyOtp({
          email: normalizedEmail,
          token: cleanToken,
          type: fallbackType,
        });
        const retryUserId = retry.data?.session?.user?.id || retry.data?.user?.id;
        if (!retry.error && retryUserId) {
          return { success: true, userId: retryUserId };
        }
      }
    }

    return {
      success: false,
      error: translateSupabaseAuthError(error?.message),
    };
  } catch (err: any) {
    return {
      success: false,
      error: translateSupabaseAuthError(err?.message || 'Failed to fetch'),
    };
  }
}

/**
 * Step 1: Send 6-digit email OTP via Supabase Auth (`signInWithOtp`).
 */
export async function sendEmailVerificationOtp(
  email: string,
  honeypot?: string
): Promise<OtpDispatchResult> {
  if (honeypot && honeypot.trim().length > 0) {
    // Silently reject bots
    return { success: false, error: 'Unable to process request.' };
  }

  const normalizedEmail = email.trim().toLowerCase();

  if (!isSupabaseConfigured) {
    return {
      success: false,
      error: 'ডাটাবেস সার্ভিস কনফিগার করা নেই। এই মুহূর্তে রেজিস্ট্রেশন করা যাচ্ছে না।',
    };
  }

  try {
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: {
        shouldCreateUser: true,
      },
    });

    if (error) {
      const msg = error.message.toLowerCase();
      return {
        success: false,
        isRateLimited: msg.includes('rate limit') || msg.includes('too many'),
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
 * Trigger confirmation email via server-side proxy
 */
async function triggerConfirmationEmail(email: string, firstName: string, lastName: string) {
  try {
    await fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, firstName, lastName, action: 'waitlist_confirmed' }),
    });
  } catch {
    // Non-blocking
  }
}

/**
 * Step 2: Verify OTP and Insert into waitlist table.
 */
export async function verifyEmailOtpAndInsertWaitlist(
  token: string,
  email: string,
  formData: WaitlistFormValues
): Promise<{ success: boolean; alreadyOnWaitlist?: boolean; error?: string }> {
  const normalizedEmail = email.trim().toLowerCase();

  if (!isSupabaseConfigured) {
    return { success: false, error: 'Database service is not configured.' };
  }

  const otpRes = await verifySupabaseEmailOtp(normalizedEmail, token);
  if (!otpRes.success || !otpRes.userId) {
    return {
      success: false,
      error: otpRes.error || 'ভুল বা মেয়াদোত্তীর্ণ ৬-ডিজিটের ভেরিফিকেশন কোড।',
    };
  }

  try {
    const userId = otpRes.userId;

    const { error: insertError } = await supabase.from('waitlist').insert({
      user_id: userId,
      first_name: formData.firstName.trim(),
      last_name: formData.lastName.trim(),
      date_of_birth: formData.dateOfBirth,
      phone: formData.phone,
      whatsapp: formData.whatsapp,
      email: normalizedEmail,
      consent_accepted: formData.consentAccepted,
      status: 'pending',
    });

    let alreadyOnWaitlist = false;

    if (insertError) {
      if (insertError.code === '23505' || insertError.message.toLowerCase().includes('duplicate key')) {
        alreadyOnWaitlist = true;
      } else {
        return {
          success: false,
          error: insertError.message || 'Could not save your waitlist entry.',
        };
      }
    }

    const confirmed: ConfirmedWaitlistRecord = {
      firstName: formData.firstName.trim(),
      lastName: formData.lastName.trim(),
      email: normalizedEmail,
      phone: formData.phone,
      whatsapp: formData.whatsapp,
      dateOfBirth: formData.dateOfBirth,
      alreadyOnWaitlist,
      confirmedAt: new Date().toISOString(),
    };

    saveConfirmedWaitlist(confirmed);
    clearWaitlistDraft();

    setCurrentUserSession({
      id: userId,
      firstName: formData.firstName.trim(),
      lastName: formData.lastName.trim(),
      email: normalizedEmail,
      phone: formData.phone,
      whatsapp: formData.whatsapp,
      status: 'pending',
      registeredAt: new Date().toISOString(),
    });

    triggerConfirmationEmail(normalizedEmail, formData.firstName.trim(), formData.lastName.trim());

    return {
      success: true,
      alreadyOnWaitlist,
    };
  } catch {
    return {
      success: false,
      error: 'ভেরিফিকেশন সম্পন্ন করার সময় একটি অপ্রত্যাশিত ত্রুটি হয়েছে।',
    };
  }
}

export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '***@email.com';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex);
  if (local.length <= 2) {
    return `${local[0] || '*'}***${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}${domain}`;
}

export interface WaitlistPublicDirectoryItem {
  id: string;
  first_name: string;
  is_me: boolean;
}

export interface WaitlistCounts {
  total: number;
}

const WAITLIST_DIR_CACHE_KEY = 'da_waitlist_dir_cache_v2';
let memoryDirCache: { items: WaitlistPublicDirectoryItem[]; total: number; timestamp: number } | null = null;

export function getCachedWaitlistDirectory(): { items: WaitlistPublicDirectoryItem[]; total: number } | null {
  if (memoryDirCache && Date.now() - memoryDirCache.timestamp < 300000) {
    return { items: memoryDirCache.items, total: memoryDirCache.total };
  }
  try {
    const raw = sessionStorage.getItem(WAITLIST_DIR_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items)) {
        memoryDirCache = parsed;
        return { items: parsed.items, total: parsed.total || parsed.items.length };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function setCachedWaitlistDirectory(items: WaitlistPublicDirectoryItem[], total: number): void {
  const payload = { items, total, timestamp: Date.now() };
  memoryDirCache = payload;
  try {
    sessionStorage.setItem(WAITLIST_DIR_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore
  }
}

export async function prefetchWaitlistDirectory(): Promise<void> {
  try {
    const [items, counts] = await Promise.all([
      fetchWaitlistPublicDirectory(),
      fetchWaitlistAggregateCounts(),
    ]);
    if (items.length > 0 || counts.total > 0) {
      setCachedWaitlistDirectory(items, counts.total);
    }
  } catch {
    // Non-blocking
  }
}

export async function fetchWaitlistPublicDirectory(
  searchTerm?: string,
  limit = 100,
  offset = 0,
  userEmail?: string,
  userPhone?: string
): Promise<WaitlistPublicDirectoryItem[]> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase.rpc('get_waitlist_directory', {
        p_search: searchTerm ? searchTerm.trim() : null,
        p_limit: limit,
        p_offset: offset,
        p_user_email: userEmail || null,
        p_user_phone: userPhone || null,
      });

      if (!error && Array.isArray(data)) {
        const mapped = data.map((item: any) => ({
          id: item.id || `app-${Math.random()}`,
          first_name: item.first_name || '',
          is_me: Boolean(item.is_me),
        }));
        if (!searchTerm && offset === 0 && mapped.length > 0) {
          const currentTotal = memoryDirCache?.total || mapped.length;
          setCachedWaitlistDirectory(mapped, currentTotal);
        }
        return mapped;
      }
    } catch {
      return [];
    }
  }
  return [];
}

export async function fetchWaitlistAggregateCounts(): Promise<WaitlistCounts> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase.rpc('get_waitlist_counts');
      if (!error && Array.isArray(data) && data[0]) {
        const total = Number(data[0].total_count) || 0;
        return { total };
      }
    } catch {
      return { total: 0 };
    }
  }
  return { total: 0 };
}

export interface PublicWaitlistResponse {
  total: number;
  items: { id: string; firstName: string; isYou: boolean }[];
  nextCursor?: string | null;
}

export async function fetchUnifiedPublicWaitlist(cursor?: string): Promise<PublicWaitlistResponse> {
  try {
    const url = cursor ? `/api/waitlist/public?cursor=${encodeURIComponent(cursor)}` : '/api/waitlist/public';
    const res = await fetch(url);
    const data = await res.json();
    if (res.ok && data) {
      return {
        total: Number(data.total) || 0,
        items: Array.isArray(data.items) ? data.items : [],
        nextCursor: data.nextCursor || null,
      };
    }
  } catch {
    // Fallback
  }
  return { total: 0, items: [], nextCursor: null };
}
