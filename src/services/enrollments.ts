import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { verifySupabaseEmailOtp } from './waitlist';

export interface StudentEnrollment {
  id: string;
  courseId: string;
  courseTitle: string;
  courseCategory: string;
  studentName: string;
  studentPhone: string;
  studentEmail?: string;
  district?: string;
  enrollmentType: 'payment' | 'promo_only';
  promoCodeUsed?: string;
  paymentMethod?: 'bKash' | 'Nagad' | 'Rocket';
  senderPhone?: string;
  trxId?: string;
  amountPaid?: number;
  status: 'pending' | 'approved' | 'rejected';
  notes?: string;
  createdAt: string;
}

export const ENROLLMENTS_STORAGE_KEY = 'da_student_enrollments_v1';

export const INITIAL_ENROLLMENTS: StudentEnrollment[] = [];

export function readLocalEnrollments(): StudentEnrollment[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ENROLLMENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudentEnrollment[]) : [];
  } catch {
    return [];
  }
}

function writeLocalEnrollments(list: StudentEnrollment[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ENROLLMENTS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchStudentEnrollments(): Promise<StudentEnrollment[]> {
  const localList = readLocalEnrollments();

  if (!isSupabaseConfigured) {
    return localList;
  }

  try {
    const { data, error } = await supabase
      .from('course_enrollments')
      .select('*')
      .order('created_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      const remoteList: StudentEnrollment[] = data.map((d) => ({
        id: d.id,
        courseId: d.course_id || '',
        courseTitle: d.course_title || '',
        courseCategory: d.course_category || '',
        studentName: d.student_name || '',
        studentPhone: d.student_phone || '',
        studentEmail: d.student_email || undefined,
        district: d.district || undefined,
        enrollmentType: (d.enrollment_type as 'payment' | 'promo_only') || 'payment',
        promoCodeUsed: d.promo_code_used || undefined,
        paymentMethod: d.payment_method || undefined,
        senderPhone: d.sender_phone || undefined,
        trxId: d.trx_id || undefined,
        amountPaid: d.amount_paid ?? 0,
        status: (d.status as 'pending' | 'approved' | 'rejected') || 'pending',
        notes: d.notes || undefined,
        createdAt: d.created_at || new Date().toISOString(),
      }));

      // Merge any local-only records that haven't synced yet
      const remoteIds = new Set(remoteList.map((r) => r.id));
      const merged = [...remoteList, ...localList.filter((l) => !remoteIds.has(l.id))];
      writeLocalEnrollments(merged);
      return merged;
    }
    return localList;
  } catch {
    return localList;
  }
}

export async function submitStudentEnrollment(
  payload: Omit<StudentEnrollment, 'id' | 'createdAt' | 'status'> & {
    id?: string;
    createdAt?: string;
    status?: 'pending' | 'approved' | 'rejected';
  }
): Promise<{ success: boolean; enrollment?: StudentEnrollment; error?: string }> {
  const newEnrollment: StudentEnrollment = {
    ...payload,
    id: payload.id || `enr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    status: payload.status || 'pending',
    createdAt: payload.createdAt || new Date().toISOString(),
  };

  // Save locally immediately so student's profile & courses stay consistent
  const currentLocal = readLocalEnrollments();
  const nextLocal = [newEnrollment, ...currentLocal.filter((e) => e.id !== newEnrollment.id)];
  writeLocalEnrollments(nextLocal);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('student-enrollments-updated', { detail: newEnrollment }));
  }

  if (!isSupabaseConfigured) {
    return { success: true, enrollment: newEnrollment };
  }

  try {
    const { error } = await supabase.from('course_enrollments').insert({
      id: newEnrollment.id,
      course_id: newEnrollment.courseId,
      course_title: newEnrollment.courseTitle,
      course_category: newEnrollment.courseCategory,
      student_name: newEnrollment.studentName,
      student_phone: newEnrollment.studentPhone,
      student_email: newEnrollment.studentEmail || null,
      district: newEnrollment.district || null,
      enrollment_type: newEnrollment.enrollmentType,
      promo_code_used: newEnrollment.promoCodeUsed || null,
      payment_method: newEnrollment.paymentMethod || null,
      sender_phone: newEnrollment.senderPhone || null,
      trx_id: newEnrollment.trxId || null,
      amount_paid: newEnrollment.amountPaid || 0,
      status: newEnrollment.status,
      created_at: newEnrollment.createdAt,
    });

    if (error) {
      // Keep local enrollment working even if table hasn't been created yet, but report if critical
      console.warn('Supabase course_enrollments upsert warning:', error.message);
    }

    return { success: true, enrollment: newEnrollment };
  } catch (err: any) {
    return { success: true, enrollment: newEnrollment, error: err?.message };
  }
}

export async function updateEnrollmentStatus(
  id: string,
  status: 'pending' | 'approved' | 'rejected',
  notes?: string
): Promise<boolean> {
  try {
    const list = await fetchStudentEnrollments();
    const index = list.findIndex((e) => e.id === id);
    if (index >= 0) {
      list[index].status = status;
      if (notes !== undefined) {
        list[index].notes = notes;
      }
      writeLocalEnrollments(list);
      window.dispatchEvent(new Event('student-enrollments-updated'));
    }
  } catch (err) {
    console.error('Failed to update status locally:', err);
    return false;
  }

  if (isSupabaseConfigured) {
    try {
      await supabase
        .from('course_enrollments')
        .update({ status, ...(notes !== undefined ? { notes } : {}) })
        .eq('id', id);
    } catch {
      // Ignore
    }
  }

  return true;
}

export async function deleteStudentEnrollment(id: string): Promise<boolean> {
  try {
    const list = await fetchStudentEnrollments();
    const updated = list.filter((e) => e.id !== id);
    writeLocalEnrollments(updated);
    window.dispatchEvent(new Event('student-enrollments-updated'));
  } catch (err) {
    console.error('Failed to delete enrollment locally:', err);
    return false;
  }

  if (isSupabaseConfigured) {
    try {
      await supabase.from('course_enrollments').delete().eq('id', id);
    } catch {
      // Ignore
    }
  }

  return true;
}

export async function verifyRegistrationEmailOtp(
  token: string,
  email: string
): Promise<{ success: boolean; userId?: string; error?: string }> {
  return verifySupabaseEmailOtp(email, token);
}

export async function verifyEmailOtpAndEnroll(
  token: string,
  email: string,
  payload: Omit<StudentEnrollment, 'id' | 'createdAt' | 'status'>
): Promise<{ success: boolean; enrollment?: StudentEnrollment; error?: string }> {
  const otpRes = await verifySupabaseEmailOtp(email, token);
  if (!otpRes.success) {
    return {
      success: false,
      error: otpRes.error || 'ভুল বা মেয়াদোত্তীর্ণ ভেরিফিকেশন কোড। অনুগ্রহ করে আবার যাচাই করুন।',
    };
  }

  return submitStudentEnrollment({
    ...payload,
    studentEmail: email.trim().toLowerCase(),
  });
}
