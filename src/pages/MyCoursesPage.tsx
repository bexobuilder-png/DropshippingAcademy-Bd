import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  Search,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchStudentEnrollments,
  StudentEnrollment,
} from '../services/enrollments';
import { fetchCoursesList } from '../services/courses';
import { CourseItem } from '../config/courses';
import { fetchStudentCertificates, Certificate } from '../services/certificates';
import {
  getCurrentUserSession,
  normalizeBdPhone,
  normalizeEmail,
  subscribeToAuthSession,
  UserSession,
} from '../services/auth';
import { useLanguage } from '../context/LanguageContext';

type CourseFilterTab = 'all' | 'pending' | 'approved' | 'completed' | 'rejected';

export const MyCoursesPage: React.FC = () => {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();

  const [session, setSession] = useState<UserSession | null>(() =>
    getCurrentUserSession()
  );
  const [enrollments, setEnrollments] = useState<StudentEnrollment[]>([]);
  const [coursesMap, setCoursesMap] = useState<Record<string, CourseItem>>({});
  const [certificatesByCourse, setCertificatesByCourse] = useState<
    Record<string, Certificate>
  >({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeTab, setActiveTab] = useState<CourseFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEnrollment, setSelectedEnrollment] =
    useState<StudentEnrollment | null>(null);

  useEffect(() => {
    return subscribeToAuthSession((nextSession) => {
      setSession(nextSession);
    });
  }, []);

  const sessionEmail = normalizeEmail(session?.email || '');
  const sessionPhone = normalizeBdPhone(
    session?.phone || session?.whatsapp || ''
  );

  const loadMyCourses = useCallback(
    async (isManualRefresh = false) => {
      if (!sessionEmail && !sessionPhone) {
        setEnrollments([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError('');

      try {
        const [allEnrollments, allCourses, studentCerts] = await Promise.all([
          fetchStudentEnrollments(),
          fetchCoursesList(),
          sessionEmail ? fetchStudentCertificates(sessionEmail) : Promise.resolve([]),
        ]);

        const matched = allEnrollments.filter((enr) => {
          const enrEmail = normalizeEmail(enr.studentEmail || '');
          const enrPhone = normalizeBdPhone(enr.studentPhone || '');
          const emailMatch = Boolean(sessionEmail && enrEmail && enrEmail === sessionEmail);
          const phoneMatch = Boolean(sessionPhone && enrPhone && enrPhone === sessionPhone);
          return emailMatch || phoneMatch;
        });

        // Deduplicate by id just in case local + remote overlap
        const uniqueMap = new Map<string, StudentEnrollment>();
        for (const item of matched) {
          if (!uniqueMap.has(item.id)) {
            uniqueMap.set(item.id, item);
          }
        }
        const sorted = Array.from(uniqueMap.values()).sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        const cMap: Record<string, CourseItem> = {};
        for (const c of allCourses) {
          cMap[c.id] = c;
        }

        const certMap: Record<string, Certificate> = {};
        for (const cert of studentCerts) {
          certMap[cert.courseId] = cert;
        }

        setEnrollments(sorted);
        setCoursesMap(cMap);
        setCertificatesByCourse(certMap);
      } catch {
        setLoadError(
          t(
            'কোর্সের তথ্য লোড করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
            'Could not load your courses. Please try again.'
          )
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [sessionEmail, sessionPhone, t]
  );

  useEffect(() => {
    loadMyCourses(false);
  }, [loadMyCourses]);

  useEffect(() => {
    const handleEnrollmentUpdate = () => {
      loadMyCourses(false);
    };
    window.addEventListener('student-enrollments-updated', handleEnrollmentUpdate);
    return () => {
      window.removeEventListener(
        'student-enrollments-updated',
        handleEnrollmentUpdate
      );
    };
  }, [loadMyCourses]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let completed = 0;
    let rejected = 0;

    for (const enr of enrollments) {
      if (enr.status === 'pending') pending += 1;
      else if (enr.status === 'rejected') rejected += 1;
      else if (enr.status === 'approved') {
        if (certificatesByCourse[enr.courseId]) {
          completed += 1;
        } else {
          approved += 1;
        }
      }
    }

    return {
      all: enrollments.length,
      pending,
      approved,
      completed,
      rejected,
    };
  }, [enrollments, certificatesByCourse]);

  const filterTabs: { id: CourseFilterTab; label: string; count: number }[] = useMemo(() => {
    const base: { id: CourseFilterTab; label: string; count: number }[] = [
      { id: 'all', label: t('সব', 'All'), count: counts.all },
      { id: 'pending', label: t('আবেদনকৃত', 'Pending'), count: counts.pending },
      { id: 'approved', label: t('চলমান', 'Ongoing'), count: counts.approved },
      { id: 'completed', label: t('সম্পন্ন', 'Completed'), count: counts.completed },
    ];
    if (counts.rejected > 0) {
      base.push({
        id: 'rejected',
        label: t('বাতিলকৃত', 'Rejected'),
        count: counts.rejected,
      });
    }
    return base;
  }, [counts, t]);

  const filteredEnrollments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return enrollments.filter((enr) => {
      const hasCert = Boolean(certificatesByCourse[enr.courseId]);

      if (activeTab === 'pending' && enr.status !== 'pending') return false;
      if (activeTab === 'rejected' && enr.status !== 'rejected') return false;
      if (activeTab === 'approved' && (enr.status !== 'approved' || hasCert)) {
        return false;
      }
      if (activeTab === 'completed' && !(enr.status === 'approved' && hasCert)) {
        return false;
      }

      if (query) {
        const matchesTitle = (enr.courseTitle || '').toLowerCase().includes(query);
        const matchesId = (enr.id || '').toLowerCase().includes(query);
        const matchesCategory = (enr.courseCategory || '').toLowerCase().includes(query);
        if (!matchesTitle && !matchesId && !matchesCategory) return false;
      }

      return true;
    });
  }, [enrollments, certificatesByCourse, activeTab, searchQuery]);

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return iso;
    }
  };

  const renderStatusIndicator = (enr: StudentEnrollment) => {
    const hasCert = Boolean(certificatesByCourse[enr.courseId]);

    if (enr.status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 shrink-0 whitespace-nowrap">
          <XCircle size={14} className="shrink-0" />
          <span>{t('বাতিলকৃত', 'Rejected')}</span>
        </span>
      );
    }

    if (enr.status === 'approved' && hasCert) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 shrink-0 whitespace-nowrap">
          <Award size={14} className="shrink-0" />
          <span>{t('সম্পন্ন', 'Completed')}</span>
        </span>
      );
    }

    if (enr.status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669] shrink-0 whitespace-nowrap">
          <CheckCircle2 size={14} className="shrink-0" />
          <span>{t('অনুমোদিত', 'Approved')}</span>
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 shrink-0 whitespace-nowrap">
        <Clock size={14} className="shrink-0" />
        <span>{t('অপেক্ষমান', 'Pending')}</span>
      </span>
    );
  };

  return (
    <main id="main-content" className="min-h-screen bg-slate-50 pb-24 sm:pb-12 sm:pl-64">
      <div className="p-4 sm:p-8 max-w-5xl mx-auto">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              {t('আমার কোর্সসমূহ', 'My Courses')}
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              {t(
                'আপনার আবেদনকৃত ও চলমান কোর্সগুলোর অবস্থান এখানে দেখুন।',
                'Track your submitted and active course enrollments.'
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadMyCourses(true)}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                size={14}
                className={refreshing ? 'animate-spin' : ''}
              />
              <span>{t('রিফ্রেশ', 'Refresh')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/registration')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{t('নতুন কোর্সে ভর্তি হন', 'Enroll New Course')}</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </div>

        {/* Filter Bar + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div
            role="tablist"
            aria-label={t('কোর্স ফিল্টার', 'Course filters')}
            className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full"
          >
            {filterTabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          {enrollments.length > 0 && (
            <div className="relative w-full sm:w-64">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('কোর্স বা আইডি খুঁজুন...', 'Search course or ID...')}
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#059669]"
              />
            </div>
          )}
        </div>

        {/* Error Banner */}
        {loadError && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle size={18} className="shrink-0 text-rose-600" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => loadMyCourses(true)}
              className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('আবার চেষ্টা করুন', 'Retry')}
            </button>
          </div>
        )}

        {/* Content States */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((item) => (
              <div
                key={item}
                className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-4 animate-pulse"
              >
                <div className="w-20 h-16 rounded-lg bg-slate-200 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-48 bg-slate-200 rounded" />
                  <div className="h-3 w-32 bg-slate-100 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredEnrollments.length === 0 ? (
          <div className="text-center py-14 px-6 bg-white rounded-xl border border-slate-200">
            <div className="w-14 h-14 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-4">
              <BookOpen size={28} />
            </div>
            <h2 className="text-base font-bold text-slate-900 mb-1">
              {enrollments.length === 0
                ? t('এখনো কোনো কোর্সে ভর্তি হননি', 'No enrolled courses yet')
                : t('এই তালিকায় কোনো কোর্স নেই', 'No matching courses found')}
            </h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
              {enrollments.length === 0
                ? t(
                    'আপনার পছন্দের ড্রপশিপিং বা গ্লোবাল ড্রপশিপিং কোর্স বেছে নিয়ে এখনই নিবন্ধন সম্পন্ন করুন।',
                    'Browse our available Dropshipping courses and submit your enrollment.'
                  )
                : t(
                    'অন্য ট্যাব নির্বাচন করুন অথবা সার্চ ফিল্টার পরিবর্তন করে দেখুন।',
                    'Try selecting another filter tab or clearing your search query.'
                  )}
            </p>
            <div className="flex items-center justify-center gap-3">
              {enrollments.length > 0 && activeTab !== 'all' ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('all');
                    setSearchQuery('');
                  }}
                  className="px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {t('সব কোর্স দেখুন', 'Show All Courses')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/registration')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <span>{t('কোর্স ব্রাউজ করুন', 'Browse Courses')}</span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {filteredEnrollments.map((enrollment) => {
              const matchedCourse = coursesMap[enrollment.courseId];
              const cert = certificatesByCourse[enrollment.courseId];
              const thumbUrl = matchedCourse?.thumbnailUrl;

              return (
                <div
                  key={enrollment.id}
                  onClick={() => setSelectedEnrollment(enrollment)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedEnrollment(enrollment);
                    }
                  }}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-slate-50/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#059669]"
                >
                  {/* Thumbnail with resilient fallback */}
                  <div className="w-full sm:w-24 h-36 sm:h-16 rounded-lg overflow-hidden bg-emerald-950/5 border border-slate-200 shrink-0 flex items-center justify-center">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={enrollment.courseTitle}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    ) : (
                      <BookOpen size={24} className="text-[#059669]" />
                    )}
                  </div>

                  {/* Primary Course Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        {enrollment.courseTitle || matchedCourse?.title || t('কোর্স', 'Course')}
                      </h3>
                      {renderStatusIndicator(enrollment)}
                    </div>

                    {/* Unboxed typographic metadata */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                      <span>
                        {enrollment.courseCategory ||
                          matchedCourse?.category ||
                          t('ড্রপশিপিং কোর্স', 'Dropshipping')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t('আবেদন:', 'Applied:')} {formatDate(enrollment.createdAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">ID: {enrollment.id}</span>
                      {typeof enrollment.amountPaid === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {enrollment.amountPaid === 0
                              ? t('ফ্রি / প্রমো', 'Free / Promo')
                              : `৳${enrollment.amountPaid.toLocaleString()}`}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Contextual Status Note */}
                    <p className="text-xs mt-2 text-slate-600">
                      {enrollment.status === 'pending' &&
                        t(
                          'আপনার পেমেন্ট ও আবেদনটি অ্যাডমিন যাচাইয়ের জন্য অপেক্ষমান আছে।',
                          'Your enrollment and payment are awaiting admin verification.'
                        )}
                      {enrollment.status === 'approved' &&
                        !cert &&
                        t(
                          'আপনার ভর্তি অনুমোদিত হয়েছে। বিস্তারিত ও কোর্স মডিউল দেখতে ক্লিক করুন।',
                          'Enrollment approved. Click to view course curriculum and details.'
                        )}
                      {enrollment.status === 'approved' &&
                        cert &&
                        t(
                          `কোর্স সম্পন্ন হয়েছে · সার্টিফিকেট আইডি: ${cert.certificateId}`,
                          `Course completed · Certificate ID: ${cert.certificateId}`
                        )}
                      {enrollment.status === 'rejected' &&
                        (enrollment.notes
                          ? `${t('বাতিলের কারণ:', 'Reason:')} ${enrollment.notes}`
                          : t(
                              'এই আবেদনটি বাতিল করা হয়েছে। সঠিক তথ্যসহ পুনরায় আবেদন করুন বা সাপোর্টে যোগাযোগ করুন।',
                              'This enrollment was rejected. Please re-apply or contact support.'
                            ))}
                    </p>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    {cert ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate('/certificates');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-50 text-[#059669] hover:bg-emerald-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t('সার্টিফিকেট', 'Certificate')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEnrollment(enrollment);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t('বিস্তারিত', 'Details')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Enrollment Detail Modal */}
      {selectedEnrollment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="enrollment-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setSelectedEnrollment(null)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500 mb-1">
                  {selectedEnrollment.courseCategory || t('কোর্স বিবরণ', 'Course Enrollment')}
                </p>
                <h2
                  id="enrollment-detail-title"
                  className="text-lg font-bold text-slate-900 leading-snug"
                >
                  {selectedEnrollment.courseTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEnrollment(null)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 text-sm">
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">{t('অবস্থান', 'Status')}</span>
                {renderStatusIndicator(selectedEnrollment)}
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">{t('ট্র্যাকিং আইডি', 'Tracking ID')}</span>
                <span className="font-mono text-xs font-semibold text-slate-900">
                  {selectedEnrollment.id}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">{t('আবেদনের তারিখ', 'Applied Date')}</span>
                <span className="font-medium text-slate-900 tabular-nums">
                  {formatDate(selectedEnrollment.createdAt)}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">{t('ভর্তির ধরন', 'Enrollment Type')}</span>
                <span className="font-medium text-slate-900 inline-flex items-center gap-1.5">
                  {selectedEnrollment.enrollmentType === 'promo_only' ? (
                    <>
                      <Ticket size={14} className="text-[#059669]" />
                      <span>
                        {t('প্রমো কোড', 'Promo Code')}
                        {selectedEnrollment.promoCodeUsed
                          ? ` (${selectedEnrollment.promoCodeUsed})`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <span>
                      {selectedEnrollment.paymentMethod || t('পেমেন্ট', 'Payment')}
                      {selectedEnrollment.promoCodeUsed
                        ? ` · ${selectedEnrollment.promoCodeUsed}`
                        : ''}
                    </span>
                  )}
                </span>
              </div>

              {selectedEnrollment.trxId && (
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Transaction ID</span>
                  <span className="font-mono text-xs font-semibold text-slate-900">
                    {selectedEnrollment.trxId}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">{t('পরিশোধিত ফি', 'Amount')}</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  ৳{(selectedEnrollment.amountPaid ?? 0).toLocaleString()}
                </span>
              </div>

              {selectedEnrollment.notes && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  <span className="font-semibold block mb-1">
                    {t('অ্যাডমিন নোট:', 'Admin Note:')}
                  </span>
                  {selectedEnrollment.notes}
                </div>
              )}
            </div>

            <div className="p-5 sm:p-6 pt-0 flex flex-col sm:flex-row gap-3">
              {selectedEnrollment.courseId && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selectedEnrollment.courseId;
                    setSelectedEnrollment(null);
                    navigate(`/course/${targetId}`);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>{t('কোর্সের বিস্তারিত দেখুন', 'View Course Details')}</span>
                  <ExternalLink size={14} />
                </button>
              )}

              {selectedEnrollment.status === 'pending' && (
                <a
                  href={`https://wa.me/8801886234567?text=${encodeURIComponent(
                    `আসসালামু আলাইকুম, আমি ${selectedEnrollment.studentName}। "${selectedEnrollment.courseTitle}" কোর্সে ভর্তি আবেদন করেছি। ট্র্যাকিং আইডি: ${selectedEnrollment.id}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{t('হোয়াটসঅ্যাপে কনফার্ম করুন', 'Confirm via WhatsApp')}</span>
                </a>
              )}

              {selectedEnrollment.status === 'rejected' && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selectedEnrollment.courseId;
                    setSelectedEnrollment(null);
                    navigate(
                      targetId ? `/registration?courseId=${targetId}` : '/registration'
                    );
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>{t('পুনরায় আবেদন করুন', 'Apply Again')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
