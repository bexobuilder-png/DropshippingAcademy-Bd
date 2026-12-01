export interface CourseItem {
  id: string;
  title: string;
  category: string;
  subtitle: string;
  description: string;
  price: number;
  discountPrice?: number;
  promoCodeEligible: boolean;
  duration: string;
  highlights: string[];
  badge?: string;
  isActive: boolean;
  sortOrder: number;
  isRunning?: boolean;
  batchName?: string;
  isVisible?: boolean;
  thumbnailUrl?: string;
  enrollmentType?: 'payment' | 'promo_only' | 'both';
  requiredPromoCode?: string;
}

export interface PromoCodeItem {
  id: string;
  code: string;
  discountType?: 'percentage' | 'fixed';
  percentage: number; // Percentage discount (1 to 50%)
  maxPercentage?: number; // Default capped at 50%
  usageLimit: number; // Max redemptions allowed
  usedCount: number; // Current redemptions
  expiresAt?: string; // Optional expiry date ISO or YYYY-MM-DD
  description: string;
  isActive: boolean;
  applicableCourseId?: string; // Specific course ID or empty/all
  minPrice?: number;
  discountValue?: number; // Fallback for fixed discount calculation
}

export const ALLOWED_CATEGORIES = [
  'ড্রপশিপিং রিসেলিং',
  'গ্লোবাল ড্রপশিপিং',
] as const;

export type CourseCategory = typeof ALLOWED_CATEGORIES[number];

export const DEFAULT_COURSES: CourseItem[] = [
  {
    id: 'reselling-dropshipping-starter',
    title: 'ড্রপশিপিং ও রিসেলিং বিজনেস মাস্টারক্লাস',
    batchName: 'রিসেলিং ব্যাচ ০১',
    category: 'ড্রপশিপিং রিসেলিং',
    subtitle: 'পণ্য না কিনেই শূন্য ইনভেস্টমেন্টে দেশি সাপ্লায়ারের মাধ্যমে রিসেলিং ও ড্রপশিপিং ব্যবসা শুরু করুন',
    description:
      'বাংলাদেশে ভেরিফায়েড হোলসেল সাপ্লায়ার সোর্সিং, ফেসবুক পেজ ও মার্কেটপ্লেস সেটআপ, কাস্টমার অর্ডার হ্যান্ডলিং এবং ক্যাশ অন ডেলিভারি (COD) কুরিয়ার ম্যানেজমেন্টের সম্পূর্ণ প্র্যাকটিক্যাল প্রশিক্ষণ।',
    price: 1500,
    discountPrice: 1000,
    promoCodeEligible: true,
    duration: '৮ সপ্তাহ · লাইভ ক্লাস ও প্রজেক্ট',
    highlights: [
      'ভেরিফায়েড দেশি হোলসেল সাপ্লায়ার নেটওয়ার্ক লিস্ট',
      'ফেসবুক পেজ, শপ ও মার্কেটপ্লেস প্রফেশনাল সেটআপ',
      'স্টেডফাস্ট ও পাঠাও কুরিয়ার COD অটোমেশন',
      'শূন্য ইনভেস্টমেন্টে প্রথম ৩০ দিনের সেলস রোডম্যাপ',
    ],
    badge: 'জনপ্রিয় ব্যাচ',
    isActive: true,
    isRunning: true,
    isVisible: true,
    sortOrder: 1,
    thumbnailUrl: '/images/dropshipping_reselling_thumbnail_1792734250256.jpg',
    enrollmentType: 'payment',
  },
  {
    id: 'reselling-fb-ads-scaling',
    title: 'ফেসবুক অ্যাডস ও লোকাল ড্রপশিপিং স্কেলিং',
    batchName: 'অ্যাডস ব্যাচ ০২',
    category: 'ড্রপশিপিং রিসেলিং',
    subtitle: 'টার্গেটেড মেটা অ্যাডস ও হাই-কনভার্টিং কন্টেন্ট দিয়ে প্রতিদিন ২০+ অর্ডার আনার কৌশল',
    description:
      'লোকাল ড্রপশিপিং ও রিসেলিং পণ্যের জন্য কম বাজেটে লাভজনক মেটা অ্যাড ক্যাম্পেইন, পিক্সেল ট্র্যাকিং, প্রোডাক্ট ভিডিও স্ক্রিপ্ট এবং রিটার্ন রেশিও কমিয়ে প্রফিট বাড়ানোর বাস্তবসম্মত গাইড।',
    price: 1800,
    discountPrice: 1200,
    promoCodeEligible: true,
    duration: '৬ সপ্তাহ · লাইভ ক্যাম্পেইন ল্যাব',
    highlights: [
      'মেটা অ্যাডস ম্যানেজার ও অডিয়েন্স টার্গেটিং ফ্রেমওয়ার্ক',
      'উইনিং প্রোডাক্ট টেস্টিং ও বাজেট স্কেলিং মেথড',
      'হাই-কনভার্টিং প্রোডাক্ট ভিডিও ও অ্যাড কপি',
      'রিটার্ন রেশিও কমিয়ে নেট প্রফিট মার্জিন বৃদ্ধি',
    ],
    badge: 'বেস্টসেলার',
    isActive: true,
    isRunning: false,
    isVisible: true,
    sortOrder: 2,
    thumbnailUrl: '/images/course_digital_marketing_1791567751610.jpg',
    enrollmentType: 'payment',
  },
  {
    id: 'reselling-ecommerce-automation',
    title: 'লোকাল ই-কমার্স স্টোর ও অর্ডার অটোমেশন',
    batchName: 'অটোমেশন ব্যাচ ০৩',
    category: 'ড্রপশিপিং রিসেলিং',
    subtitle: 'কোডিং ছাড়াই ল্যান্ডিং পেজ, ইনভয়েস ও অটোমেটেড অর্ডার ট্র্যাকিং সিস্টেম তৈরি করুন',
    description:
      'ফেসবুকের পাশাপাশি নিজস্ব ওয়েবসাইট ও ল্যান্ডিং পেজ তৈরি, বিকাশ/নগদ/COD চেকআউট, ফেইক অর্ডার ফিল্টারিং এবং টিম ছাড়াই রিসেলিং ব্যবসা পরিচালনার স্মার্ট অটোমেশন।',
    price: 2000,
    discountPrice: 1500,
    promoCodeEligible: true,
    duration: '৬ সপ্তাহ · প্র্যাকটিক্যাল ওয়ার্কশপ',
    highlights: [
      'সিঙ্গেল-প্রোডাক্ট হাই-কনভার্টিং ল্যান্ডিং পেজ ডিজাইন',
      'কুরিয়ার এপিআই ইন্টিগ্রেশন ও ফেইক অর্ডার প্রটেকশন',
      'হোয়াটসঅ্যাপ ও মেসেঞ্জার অর্ডার কনফার্মেশন বট',
      'কাস্টমার রিটেনশন ও রি-মার্কেটিং ফানেল সেটআপ',
    ],
    badge: 'নতুন ব্যাচ',
    isActive: true,
    isRunning: false,
    isVisible: true,
    sortOrder: 3,
    thumbnailUrl: '/images/course_dropshipping_basic_1791567728755.jpg',
    enrollmentType: 'payment',
  },
  {
    id: 'global-shopify-dropshipping-pro',
    title: 'গ্লোবাল শপিফাই ড্রপশিপিং মাস্টারক্লাস',
    batchName: 'গ্লোবাল ব্যাচ ০১',
    category: 'গ্লোবাল ড্রপশিপিং',
    subtitle: 'বাংলাদেশ থেকেই US, UK ও ইউরোপের বাজারে প্রফিটেবল শপিফাই ড্রপশিপিং স্টোর গড়ে তুলুন',
    description:
      'আন্তর্জাতিক মার্কেটের জন্য প্রিমিয়াম শপিফাই স্টোর ডিজাইন, উইনিং প্রোডাক্ট রিসার্চ, CJdropshipping ও AutoDS ফুলফিলমেন্ট এবং ডলার পেমেন্ট গেটওয়ে সেটআপের এ-টু-জেড হ্যান্ডস-অন ট্রেনিং।',
    price: 3000,
    discountPrice: 2000,
    promoCodeEligible: true,
    duration: '১০ সপ্তাহ · লাইভ ইন্টারন্যাশনাল মেন্টরশিপ',
    highlights: [
      'US/UK মার্কেট উপযোগী ব্র্যান্ডেড শপিফাই স্টোর বিল্ডিং',
      'গ্লোবাল উইনিং প্রোডাক্ট রিসার্চ ও কম্পিটিটর অ্যানালাইসিস',
      'CJdropshipping ও প্রাইভেট সাপ্লায়ার এজেন্ট ফুলফিলমেন্ট',
      'ইন্টারন্যাশনাল পেমেন্ট গেটওয়ে ও ডলার উইথড্রয়াল গাইড',
    ],
    badge: 'প্রিমিয়াম',
    isActive: true,
    isRunning: false,
    isVisible: true,
    sortOrder: 4,
    thumbnailUrl: '/images/dropshipping_international_thumbnail_1792734264813.jpg',
    enrollmentType: 'payment',
  },
  {
    id: 'global-tiktok-meta-ads',
    title: 'গ্লোবাল টিকটক ও মেটা অ্যাডস স্কেলিং',
    batchName: 'গ্লোবাল অ্যাডস ০২',
    category: 'গ্লোবাল ড্রপশিপিং',
    subtitle: 'আন্তর্জাতিক ক্রেতাদের কাছে TikTok Ads ও Meta Ads দিয়ে ডলারে সেলস স্কেল করার কৌশল',
    description:
      'ইউএসএ ও ইউরোপের বাজারে ভাইরাল UGC ভিডিও অ্যাড তৈরি, TikTok Ads Manager এবং Meta CBO/ABO টেস্টিং ফ্রেমওয়ার্ক ব্যবহার করে ধারাবাহিক ডলার সেলস আনার পূর্ণাঙ্গ প্রশিক্ষণ।',
    price: 2500,
    discountPrice: 1800,
    promoCodeEligible: true,
    duration: '৮ সপ্তাহ · লাইভ অ্যাড অ্যাকাউন্ট রিভিউ',
    highlights: [
      'TikTok ও Meta গ্লোবাল অ্যাড অ্যাকাউন্ট সেটআপ ও পলিসি',
      'ভাইরাল UGC ভিডিও ক্রিয়েটিভ, হুক ও এডিটিং ফর্মুলা',
      'ROAS, CPA ও ব্রেক-ইভেন অ্যানালাইসিস এবং স্কেলিং মেথড',
      'লাইভ ইন্টারন্যাশনাল ড্রপশিপিং স্টোর কেস স্টাডি',
    ],
    badge: 'অ্যাডভান্সড',
    isActive: true,
    isRunning: false,
    isVisible: true,
    sortOrder: 5,
    thumbnailUrl: '/images/course_shopify_ecommerce_1791567740931.jpg',
    enrollmentType: 'payment',
  },
  {
    id: 'global-product-branding-llc',
    title: 'ইন্টারন্যাশনাল প্রোডাক্ট রিসার্চ ও ব্র্যান্ড বিল্ডিং',
    batchName: 'ব্র্যান্ড ব্যাচ ০৩',
    category: 'গ্লোবাল ড্রপশিপিং',
    subtitle: 'সিঙ্গেল-প্রোডাক্ট ব্র্যান্ডেড স্টোর, প্রাইভেট লেবেলিং এবং গ্লোবাল বিজনেস সেটআপ',
    description:
      'সাধারণ ড্রপশিপিং থেকে বেরিয়ে হাই-ভ্যালু ব্র্যান্ডেড স্টোর তৈরি, কাস্টম প্যাকেজিং, স্পাই টুল ব্যবহার করে ট্রেন্ডিং নিস নির্বাচন এবং দীর্ঘমেয়াদি গ্লোবাল ই-কমার্স ব্র্যান্ড গঠন।',
    price: 2500,
    discountPrice: 1500,
    promoCodeEligible: true,
    duration: '৬ সপ্তাহ · গ্লোবাল ব্র্যান্ডিং ল্যাব',
    highlights: [
      'অ্যাডভান্সড প্রোডাক্ট স্পাই টুল ও মার্কেট ভ্যালিডেশন',
      'প্রাইভেট লেবেলিং, কাস্টম লোগো ও ব্র্যান্ড প্যাকেজিং',
      'Klaviyo ইমেইল মার্কেটিং ও অ্যাবান্ডন্ড কার্ট রিকভারি',
      'গ্লোবাল কাস্টমার সাপোর্ট ও চার্জব্যাক প্রতিরোধ কৌশল',
    ],
    badge: 'বিশেষ ছাড়',
    isActive: true,
    isRunning: false,
    isVisible: true,
    sortOrder: 6,
    thumbnailUrl: '/images/hero_laptop_business_1791567717121.jpg',
    enrollmentType: 'payment',
  },
];

export const DEFAULT_PROMO_CODES: PromoCodeItem[] = [];


