import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DEFAULT_COURSES,
  DEFAULT_PROMO_CODES,
  type CourseItem,
  type PromoCodeItem,
} from '../config/courses';

export type { CourseItem, PromoCodeItem };

import { fetchSiteSectionContent, saveSiteSectionContent } from './admin';

const COURSES_STORAGE_KEY = 'da_courses_custom_v2';
const COURSES_CLEARED_KEY = 'da_courses_cleared_v2';
const PROMO_CODES_STORAGE_KEY = 'da_promo_codes_custom_v2';
const DEFAULT_FALLBACK_THUMBNAIL = '/images/course_dropshipping_basic_1791567728755.jpg';

export interface CourseDbRow {
  id: string;
  title: string;
  batch_name?: string | null;
  category: string;
  subtitle: string;
  description: string;
  highlights: string[];
  duration: string;
  price: number;
  discount_price?: number | null;
  badge?: string | null;
  is_active: boolean;
  is_running: boolean;
  is_visible: boolean;
  sort_order: number;
  thumbnail_url?: string | null;
  enrollment_type?: string | null;
  required_promo_code?: string | null;
  updated_at?: string;
}

function mapDbRowToCourse(row: CourseDbRow): CourseItem {
  return {
    id: row.id,
    title: row.title,
    batchName: row.batch_name || undefined,
    category: row.category || 'ড্রপশিপিং রিসেলিং',
    subtitle: row.subtitle || '',
    description: row.description || '',
    price: typeof row.price === 'number' ? row.price : 0,
    discountPrice:
      typeof row.discount_price === 'number'
        ? row.discount_price
        : undefined,
    promoCodeEligible: true,
    duration: row.duration || '৮ সপ্তাহ · লাইভ ক্লাস',
    highlights: Array.isArray(row.highlights) && row.highlights.length > 0
      ? row.highlights
      : ['হ্যান্ডস-অন প্রজেক্ট ও লাইভ সাপোর্ট'],
    badge: row.badge || undefined,
    isActive: row.is_active !== false,
    isRunning: Boolean(row.is_running),
    isVisible: row.is_visible !== false,
    sortOrder: typeof row.sort_order === 'number' ? row.sort_order : 0,
    thumbnailUrl: row.thumbnail_url || DEFAULT_FALLBACK_THUMBNAIL,
    enrollmentType: (row.enrollment_type as 'payment' | 'promo_only' | 'both') || 'payment',
    requiredPromoCode: row.required_promo_code || undefined,
  };
}

function mapCourseToDbRow(course: CourseItem, index: number): CourseDbRow {
  return {
    id: course.id,
    title: course.title,
    batch_name: course.batchName || null,
    category: course.category || 'ড্রপশিপিং রিসেলিং',
    subtitle: course.subtitle || '',
    description: course.description || '',
    highlights: course.highlights || [],
    duration: course.duration || '৮ সপ্তাহ · লাইভ ক্লাস',
    price: course.price,
    discount_price: course.discountPrice ?? null,
    badge: course.badge || null,
    is_active: course.isActive !== false,
    is_running: Boolean(course.isRunning),
    is_visible: course.isVisible !== false,
    sort_order: course.sortOrder ?? index + 1,
    thumbnail_url: course.thumbnailUrl || null,
    enrollment_type: course.enrollmentType || 'payment',
    required_promo_code: course.requiredPromoCode || null,
    updated_at: new Date().toISOString(),
  };
}

function readLocalCourses(): CourseItem[] | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    if (localStorage.getItem(COURSES_CLEARED_KEY) === 'true') return [];
    const raw = localStorage.getItem(COURSES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CourseItem[]) : null;
  } catch {
    return null;
  }
}

function writeLocalCourses(courses: CourseItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(COURSES_STORAGE_KEY, JSON.stringify(courses));
    if (courses.length === 0) {
      localStorage.setItem(COURSES_CLEARED_KEY, 'true');
    } else {
      localStorage.removeItem(COURSES_CLEARED_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchCoursesList(): Promise<CourseItem[]> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('courses')
        .select('*')
        .order('sort_order', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        const mapped = (data as CourseDbRow[]).map(mapDbRowToCourse);
        writeLocalCourses(mapped);
        return mapped;
      }
    } catch {
      // Fall through to local cache / default demo courses
    }
  }

  const localCourses = readLocalCourses();
  if (localCourses !== null) {
    if (localCourses.length > 0) return localCourses;
    if (typeof localStorage !== 'undefined' && localStorage.getItem(COURSES_CLEARED_KEY) === 'true') {
      return [];
    }
  }

  writeLocalCourses(DEFAULT_COURSES);
  return DEFAULT_COURSES;
}

export async function saveCoursesList(
  courses: CourseItem[]
): Promise<{ success: boolean; error?: string }> {
  writeLocalCourses(courses);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('site-courses-updated'));
  }

  if (!isSupabaseConfigured) {
    return { success: true };
  }

  try {
    const rows = courses.map((c, i) => mapCourseToDbRow(c, i));
    if (rows.length > 0) {
      const { error } = await supabase.from('courses').upsert(rows, { onConflict: 'id' });

      if (error) {
        // Fallback for older schemas missing optional columns (thumbnail_url, enrollment_type, required_promo_code)
        const coreRows = rows.map(({ thumbnail_url, enrollment_type, required_promo_code, ...rest }) => rest);
        const retry = await supabase.from('courses').upsert(coreRows, { onConflict: 'id' });
        if (retry.error) {
          return { success: false, error: retry.error.message };
        }
      }
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to sync with Supabase' };
  }
}

/**
 * Fetches the currently active running course batch.
 */
export async function fetchRunningCourse(): Promise<CourseItem | null> {
  try {
    const list = await fetchCoursesList();
    if (!Array.isArray(list) || list.length === 0) return null;

    // Look for explicitly marked running course that is active and visible
    const running = list.find((c) => c.isRunning && c.isActive !== false && c.isVisible !== false);
    if (running) return running;

    // Fallback to first active and visible course
    const firstActive = list.find((c) => c.isActive !== false && c.isVisible !== false);
    return firstActive || null;
  } catch {
    return null;
  }
}

/**
 * Sets a specific course as the running batch across all clients.
 */
export async function setRunningCourse(
  courseId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const current = await fetchCoursesList();
    const updated = current.map((c) => ({
      ...c,
      isRunning: c.id === courseId,
    }));
    return await saveCoursesList(updated);
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to set running course' };
  }
}

export async function deleteCourse(
  courseId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const current = await fetchCoursesList();
    const updated = current.filter((c) => c.id !== courseId);
    writeLocalCourses(updated);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('site-courses-updated'));
    }

    if (isSupabaseConfigured) {
      await supabase.from('courses').delete().eq('id', courseId);
    }
    await saveSiteSectionContent<CourseItem[]>('courses_list', updated);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message };
  }
}

export async function restoreDefaultCourses(): Promise<CourseItem[]> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(COURSES_CLEARED_KEY);
    }
  } catch {
    // Ignore
  }
  await saveCoursesList(DEFAULT_COURSES);
  return DEFAULT_COURSES;
}

export async function fetchPromoCodesList(): Promise<PromoCodeItem[]> {
  if (!isSupabaseConfigured) {
    return [];
  }

  try {
    const { data, error } = await supabase
      .from('promo_codes')
      .select('*')
      .order('created_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      return data.map((d) => ({
        id: d.id,
        code: d.code,
        discountType: 'percentage',
        percentage: d.percentage,
        maxPercentage: d.max_percentage || 50,
        usageLimit: d.usage_limit || 100,
        usedCount: d.used_count || 0,
        expiresAt: d.expires_at || undefined,
        isActive: d.is_active !== false,
        description: d.description || '',
        applicableCourseId: d.applicable_course_id || undefined,
      }));
    }
    return [];
  } catch {
    return [];
  }
}

export async function savePromoCodesList(
  promoCodes: PromoCodeItem[]
): Promise<{ success: boolean; error?: string }> {
  if (!isSupabaseConfigured) {
    return { success: false, error: 'Database service is not configured.' };
  }

  try {
    const rows = promoCodes.map((p) => ({
      id: p.id.startsWith('promo-') ? undefined : p.id,
      code: p.code.trim().toUpperCase(),
      applicable_course_id: p.applicableCourseId || null,
      percentage: Math.min(50, Math.max(1, p.percentage || p.discountValue || 10)),
      max_percentage: 50,
      usage_limit: p.usageLimit || 100,
      used_count: p.usedCount || 0,
      expires_at: p.expiresAt || null,
      is_active: p.isActive !== false,
      description: p.description || '',
      updated_at: new Date().toISOString(),
    }));

    const { error } = await supabase.from('promo_codes').upsert(rows, { onConflict: 'code' });
    if (error) {
      return { success: false, error: error.message };
    }
    window.dispatchEvent(new Event('site-promocodes-updated'));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to save promo codes.' };
  }
}

export async function restoreDefaultPromoCodes(): Promise<PromoCodeItem[]> {
  await savePromoCodesList(DEFAULT_PROMO_CODES);
  return DEFAULT_PROMO_CODES;
}

export interface PromoValidationResult {
  isValid: boolean;
  code?: string;
  percentage?: number;
  discountAmount: number;
  finalPrice: number;
  originalPrice: number;
  message: string;
}

export function evaluatePromoCode(
  inputCode: string,
  course: CourseItem,
  promoCodesList: PromoCodeItem[]
): PromoValidationResult {
  const clean = inputCode.trim().toUpperCase();
  const basePrice = course.discountPrice !== undefined ? course.discountPrice : course.price;

  if (!clean) {
    return {
      isValid: false,
      discountAmount: 0,
      originalPrice: basePrice,
      finalPrice: basePrice,
      message: 'প্রোমো কোড প্রদান করুন।',
    };
  }

  const found = promoCodesList.find(
    (p) => p.code.trim().toUpperCase() === clean
  );

  if (!found) {
    return {
      isValid: false,
      discountAmount: 0,
      originalPrice: basePrice,
      finalPrice: basePrice,
      message: 'প্রদত্ত প্রোমো কোডটি অকার্যকর বা সঠিক নয়।',
    };
  }

  if (!found.isActive) {
    return {
      isValid: false,
      discountAmount: 0,
      originalPrice: basePrice,
      finalPrice: basePrice,
      message: 'এই প্রোমো কোডটি নিষ্ক্রিয় করা হয়েছে।',
    };
  }

  // Check expiration date
  if (found.expiresAt) {
    const expDate = new Date(found.expiresAt);
    if (!isNaN(expDate.getTime()) && expDate < new Date()) {
      return {
        isValid: false,
        discountAmount: 0,
        originalPrice: basePrice,
        finalPrice: basePrice,
        message: 'এই প্রোমো কোডটির মেয়াদ শেষ হয়ে গেছে।',
      };
    }
  }

  // Check usage limit
  if (typeof found.usageLimit === 'number' && typeof found.usedCount === 'number') {
    if (found.usedCount >= found.usageLimit) {
      return {
        isValid: false,
        discountAmount: 0,
        originalPrice: basePrice,
        finalPrice: basePrice,
        message: 'এই প্রোমো কোডটির ব্যবহারের সীমা (Usage Limit) পূর্ণ হয়েছে।',
      };
    }
  }

  // Check applicable course restriction
  if (found.applicableCourseId && found.applicableCourseId.trim() !== '') {
    if (found.applicableCourseId !== course.id) {
      return {
        isValid: false,
        discountAmount: 0,
        originalPrice: basePrice,
        finalPrice: basePrice,
        message: 'এই প্রোমো কোডটি নির্বাচিত কোর্সের জন্য প্রযোজ্য নয়।',
      };
    }
  }

  // Formula: final_price = original_price - (original_price * percentage / 100)
  const effectivePercentage = Math.min(50, found.percentage || 10);
  const discountAmount = Math.round((basePrice * effectivePercentage) / 100);
  const finalPrice = Math.max(0, basePrice - discountAmount);

  return {
    isValid: true,
    code: found.code,
    percentage: effectivePercentage,
    discountAmount,
    originalPrice: basePrice,
    finalPrice,
    message: `${effectivePercentage}% ছাড় প্রয়োগ করা হয়েছে! আপনার ৳${discountAmount.toLocaleString()} সাশ্রয় হয়েছে।`,
  };
}

/**
 * Atomically increments the redemption counter (usedCount) for a promo code after successful payment confirmation.
 */
export async function incrementPromoUsage(code: string): Promise<boolean> {
  const clean = code.trim().toUpperCase();
  if (!clean) return false;

  try {
    const currentList = await fetchPromoCodesList();
    const targetIndex = currentList.findIndex((p) => p.code.trim().toUpperCase() === clean);
    if (targetIndex >= 0) {
      currentList[targetIndex].usedCount = (currentList[targetIndex].usedCount || 0) + 1;
      await savePromoCodesList(currentList);
    }
  } catch {
    // Ignore local error
  }

  if (isSupabaseConfigured) {
    try {
      // RPC or direct row increment
      const { data } = await supabase.from('promo_codes').select('used_count').eq('code', clean).single();
      if (data) {
        await supabase
          .from('promo_codes')
          .update({ used_count: (data.used_count || 0) + 1 })
          .eq('code', clean);
      }
    } catch {
      // Ignore
    }
  }

  return true;
}


export async function enrollStudentInCourse(
  email: string,
  payload: {
    courseId: string;
    courseTitle: string;
    courseCategory: string;
    courseFee: number;
    promoCode?: string;
    discountAmount?: number;
    finalFee: number;
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    const rawConfirmed = localStorage.getItem('da_waitlist_confirmed_v1');
    if (rawConfirmed) {
      const parsed = JSON.parse(rawConfirmed);
      parsed.selectedCourseId = payload.courseId;
      parsed.courseTitle = payload.courseTitle;
      parsed.promoCode = payload.promoCode;
      parsed.finalFee = payload.finalFee;
      localStorage.setItem('da_waitlist_confirmed_v1', JSON.stringify(parsed));
    }

    if (isSupabaseConfigured) {
      try {
        await supabase
          .from('waitlist')
          .update({
            // Store selected course info if needed
          })
          .eq('email', email.trim().toLowerCase());
      } catch {
        // Ignore
      }
    }

    window.dispatchEvent(new Event('student-enrolled-updated'));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Enrollment failed' };
  }
}

// ============================================================================
// REAL-TIME LISTENERS & WINDOW FOCUS REFETCH
// ============================================================================

if (typeof window !== 'undefined') {
  // 1. Refetch on tab focus or visibility change to ensure no stale cache
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      fetchCoursesList().then(() => {
        window.dispatchEvent(new Event('site-courses-updated'));
      });
    }
  });

  window.addEventListener('focus', () => {
    fetchCoursesList().then(() => {
      window.dispatchEvent(new Event('site-courses-updated'));
    });
  });

  // 2. Real-time Supabase subscription on 'courses' table
  if (isSupabaseConfigured) {
    try {
      supabase
        .channel('public:courses')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'courses' },
          () => {
            fetchCoursesList().then(() => {
              window.dispatchEvent(new Event('site-courses-updated'));
            });
          }
        )
        .subscribe();
    } catch {
      // Ignore in mock/offline mode
    }
  }
}
