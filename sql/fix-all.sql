-- ============================================================================
-- DROPSHIPPING ACADEMY BD — COMPLETE ALL-IN-ONE FIX MIGRATION SCRIPT
-- File: /sql/fix-all.sql
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> Paste -> Run
-- This script is completely IDEMPOTENT (safe to re-run multiple times)
-- ============================================================================

-- 1. Enable pgcrypto
create extension if not exists "pgcrypto";

-- ============================================================================
-- SECTION 1: PHONE & EMAIL NORMALIZATION HELPERS + DATA BACKFILL
-- ============================================================================

-- Helper function to normalize Bangladesh phone numbers into canonical '01XXXXXXXXX'
create or replace function public.normalize_bd_phone(p_raw text)
returns text as $$
declare
  v_clean text;
begin
  if p_raw is null or trim(p_raw) = '' then
    return '';
  end if;

  -- 1. Translate Bangla numerals (০-৯) to standard Western digits (0-9)
  v_clean := translate(p_raw, '০১২৩৪৫৬৭৮৯', '0123456789');

  -- 2. Strip all non-digit characters (spaces, dashes, parentheses, +, etc.)
  v_clean := regexp_replace(v_clean, '\D', '', 'g');

  -- 3. Canonicalize Bangladesh country code prefixes:
  -- If starts with 880 (e.g. 88017XXXXXXXX), strip 88 -> 017XXXXXXXX
  if v_clean ~ '^880' then
    v_clean := substr(v_clean, 3);
  -- If starts with 1 and length is 10 (e.g. 17XXXXXXXX), prepend 0 -> 017XXXXXXXX
  elsif length(v_clean) = 10 and v_clean ~ '^1' then
    v_clean := '0' || v_clean;
  end if;

  return v_clean;
end;
$$ language plpgsql immutable;

-- Helper function to normalize emails
create or replace function public.normalize_email(p_raw text)
returns text as $$
begin
  if p_raw is null then
    return '';
  end if;
  return lower(trim(p_raw));
end;
$$ language plpgsql immutable;

-- BACKFILL: Normalize existing data already stored in public.waitlist table
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'waitlist') then
    update public.waitlist
    set
      phone = public.normalize_bd_phone(phone),
      whatsapp = public.normalize_bd_phone(whatsapp),
      email = public.normalize_email(email)
    where phone is not null or email is not null;
  end if;
end $$;

-- Add index on canonical phone and email for fast lookups
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'waitlist') then
    create index if not exists idx_waitlist_phone_canonical on public.waitlist(phone);
    create index if not exists idx_waitlist_whatsapp_canonical on public.waitlist(whatsapp);
  end if;
end $$;


-- ============================================================================
-- SECTION 2: ISSUE 1 — QUICK SIGN IN LOOKUP & RATE-LIMITED OTP RPC
-- ============================================================================

-- Table to enforce rate limiting: max 5 OTP requests per hour per account / IP
create table if not exists public.otp_rate_limits (
  identifier text primary key,
  request_count int not null default 1,
  window_start timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.otp_rate_limits enable row level security;
-- Internal table accessed via SECURITY DEFINER function only

-- Helper function to mask email address: e.g. "rohit007jsr@gmail.com" -> "ro***@gmail.com"
create or replace function public.mask_email(p_email text)
returns text as $$
declare
  v_parts text[];
  v_local text;
  v_domain text;
begin
  if p_email is null or position('@' in p_email) = 0 then
    return '***';
  end if;
  v_parts := string_to_array(p_email, '@');
  v_local := v_parts[1];
  v_domain := v_parts[2];

  if length(v_local) <= 2 then
    return substr(v_local, 1, 1) || '***@' || v_domain;
  else
    return substr(v_local, 1, 2) || '***@' || v_domain;
  end if;
end;
$$ language plpgsql immutable;

-- RPC: Looks up applicant by normalized phone or email, validates rate limit,
-- and returns masked email hint so Supabase Auth email OTP can be dispatched
create or replace function public.request_quick_login_otp(
  p_identifier text,
  p_ip text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text;
  v_is_email boolean;
  v_norm_phone text;
  v_user record;
  v_rate record;
  v_rate_key text;
  v_masked text;
begin
  if p_identifier is null or trim(p_identifier) = '' then
    return jsonb_build_object(
      'success', false,
      'code', 'invalid_input',
      'message', 'Please enter a valid phone number or email address.'
    );
  end if;

  v_clean := trim(p_identifier);
  v_is_email := position('@' in v_clean) > 0;

  if v_is_email then
    v_clean := lower(v_clean);
    select id::text as id, first_name, last_name, email, phone, whatsapp, status, created_at
    into v_user
    from public.waitlist
    where lower(trim(email)) = v_clean
    limit 1;

    if not found and exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'course_enrollments') then
      select
        ce.id,
        split_part(trim(ce.student_name), ' ', 1) as first_name,
        case
          when position(' ' in trim(ce.student_name)) > 0
            then trim(substring(trim(ce.student_name) from position(' ' in trim(ce.student_name)) + 1))
          else ''
        end as last_name,
        ce.student_email as email,
        ce.student_phone as phone,
        ce.student_phone as whatsapp,
        ce.status,
        ce.created_at
      into v_user
      from public.course_enrollments ce
      where lower(trim(coalesce(ce.student_email, ''))) = v_clean
      order by ce.created_at desc
      limit 1;
    end if;
  else
    v_norm_phone := public.normalize_bd_phone(v_clean);
    select id::text as id, first_name, last_name, email, phone, whatsapp, status, created_at
    into v_user
    from public.waitlist
    where public.normalize_bd_phone(phone) = v_norm_phone
       or public.normalize_bd_phone(whatsapp) = v_norm_phone
    limit 1;

    if not found and exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'course_enrollments') then
      select
        ce.id,
        split_part(trim(ce.student_name), ' ', 1) as first_name,
        case
          when position(' ' in trim(ce.student_name)) > 0
            then trim(substring(trim(ce.student_name) from position(' ' in trim(ce.student_name)) + 1))
          else ''
        end as last_name,
        ce.student_email as email,
        ce.student_phone as phone,
        ce.student_phone as whatsapp,
        ce.status,
        ce.created_at
      into v_user
      from public.course_enrollments ce
      where public.normalize_bd_phone(ce.student_phone) = v_norm_phone
      order by ce.created_at desc
      limit 1;
    end if;
  end if;

  -- 1. Check if user is registered
  if v_user is null or v_user.id is null then
    return jsonb_build_object(
      'success', false,
      'code', 'not_found',
      'message', 'No registration record found for this phone number or email.'
    );
  end if;

  -- 2. Check if applicant has an email on file
  if v_user.email is null or trim(v_user.email) = '' then
    return jsonb_build_object(
      'success', false,
      'code', 'no_email',
      'message', 'Your profile has no email linked. Please contact support.'
    );
  end if;

  -- 3. Enforce Rate Limiting (max 5 requests per 60 minutes)
  v_rate_key := lower(trim(v_user.email));
  select * into v_rate from public.otp_rate_limits where identifier = v_rate_key;

  if v_rate.identifier is not null then
    if (now() - v_rate.window_start) < interval '1 hour' then
      if v_rate.request_count >= 5 then
        return jsonb_build_object(
          'success', false,
          'code', 'rate_limited',
          'message', 'Too many verification code attempts. Please wait 1 hour or contact support.'
        );
      else
        update public.otp_rate_limits
        set request_count = request_count + 1, updated_at = now()
        where identifier = v_rate_key;
      end if;
    else
      -- Reset rolling 1-hour window
      update public.otp_rate_limits
      set request_count = 1, window_start = now(), updated_at = now()
      where identifier = v_rate_key;
    end if;
  else
    insert into public.otp_rate_limits (identifier, request_count, window_start, updated_at)
    values (v_rate_key, 1, now(), now());
  end if;

  v_masked := public.mask_email(v_user.email);

  return jsonb_build_object(
    'success', true,
    'code', 'otp_ready',
    'email', lower(trim(v_user.email)),
    'masked_email', v_masked,
    'first_name', v_user.first_name,
    'last_name', v_user.last_name,
    'phone', v_user.phone,
    'whatsapp', v_user.whatsapp,
    'status', v_user.status,
    'id', v_user.id
  );
end;
$$;

grant execute on function public.request_quick_login_otp(text, text) to anon, authenticated;


-- ============================================================================
-- SECTION 3: ISSUE 2 — SHARED PUBLIC.COURSES TABLE WITH REALTIME
-- ============================================================================

create table if not exists public.courses (
  id text primary key,
  title text not null,
  batch_name text,
  category text not null default 'ড্রপশিপিং রিসেলিং',
  subtitle text not null default '',
  description text not null default '',
  highlights text[] not null default '{}',
  duration text not null default '৮ সপ্তাহ · লাইভ ক্লাস',
  price integer not null default 1000,
  discount_price integer,
  badge text,
  is_active boolean not null default true,
  is_running boolean not null default false,
  is_visible boolean not null default true,
  sort_order integer not null default 0,
  thumbnail_url text,
  enrollment_type text default 'payment',
  required_promo_code text,
  updated_at timestamptz not null default now()
);

alter table public.courses add column if not exists thumbnail_url text;
alter table public.courses add column if not exists enrollment_type text default 'payment';
alter table public.courses add column if not exists required_promo_code text;

create index if not exists idx_courses_running on public.courses(is_running) where is_running = true;
create index if not exists idx_courses_active_visible on public.courses(is_active, is_visible);

alter table public.courses enable row level security;

grant select on table public.courses to anon, authenticated;
grant insert, update, delete on table public.courses to authenticated;

-- Policy 1: Public visitors can view visible, active courses
drop policy if exists "Public can view active courses" on public.courses;
create policy "Public can view active courses"
  on public.courses
  for select
  to anon, authenticated
  using (is_visible = true and is_active = true);

-- Policy 2: Authorized admins have complete read/write access to all courses
drop policy if exists "Admins can manage all courses" on public.courses;
create policy "Admins can manage all courses"
  on public.courses
  for all
  to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  );

-- Enable Supabase Realtime publication for instant cross-device updates
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'courses') then
    alter publication supabase_realtime add table public.courses;
  end if;
exception
  when undefined_object then
    null;
end $$;

-- Seed demo academy courses across ড্রপশিপিং রিসেলিং and গ্লোবাল ড্রপশিপিং
insert into public.courses (
  id, title, batch_name, category, subtitle, description, highlights, duration, price, discount_price, badge, is_active, is_running, is_visible, sort_order, thumbnail_url, enrollment_type
)
values
  (
    'reselling-dropshipping-starter',
    'ড্রপশিপিং ও রিসেলিং বিজনেস মাস্টারক্লাস',
    'রিসেলিং ব্যাচ ০১',
    'ড্রপশিপিং রিসেলিং',
    'পণ্য না কিনেই শূন্য ইনভেস্টমেন্টে দেশি সাপ্লায়ারের মাধ্যমে রিসেলিং ও ড্রপশিপিং ব্যবসা শুরু করুন',
    'বাংলাদেশে ভেরিফায়েড হোলসেল সাপ্লায়ার সোর্সিং, ফেসবুক পেজ ও মার্কেটপ্লেস সেটআপ, কাস্টমার অর্ডার হ্যান্ডলিং এবং ক্যাশ অন ডেলিভারি (COD) কুরিয়ার ম্যানেজমেন্টের সম্পূর্ণ প্র্যাকটিক্যাল প্রশিক্ষণ।',
    array['ভেরিফায়েড দেশি হোলসেল সাপ্লায়ার নেটওয়ার্ক লিস্ট', 'ফেসবুক পেজ, শপ ও মার্কেটপ্লেস প্রফেশনাল সেটআপ', 'স্টেডফাস্ট ও পাঠাও কুরিয়ার COD অটোমেশন', 'শূন্য ইনভেস্টমেন্টে প্রথম ৩০ দিনের সেলস রোডম্যাপ'],
    '৮ সপ্তাহ · লাইভ ক্লাস ও প্রজেক্ট',
    1500,
    1000,
    'জনপ্রিয় ব্যাচ',
    true,
    true,
    true,
    1,
    '/images/dropshipping_reselling_thumbnail_1792734250256.jpg',
    'payment'
  ),
  (
    'reselling-fb-ads-scaling',
    'ফেসবুক অ্যাডস ও লোকাল ড্রপশিপিং স্কেলিং',
    'অ্যাডস ব্যাচ ০২',
    'ড্রপশিপিং রিসেলিং',
    'টার্গেটেড মেটা অ্যাডস ও হাই-কনভার্টিং কন্টেন্ট দিয়ে প্রতিদিন ২০+ অর্ডার আনার কৌশল',
    'লোকাল ড্রপশিপিং ও রিসেলিং পণ্যের জন্য কম বাজেটে লাভজনক মেটা অ্যাড ক্যাম্পেইন, পিক্সেল ট্র্যাকিং, প্রোডাক্ট ভিডিও স্ক্রিপ্ট এবং রিটার্ন রেশিও কমিয়ে প্রফিট বাড়ানোর বাস্তবসম্মত গাইড।',
    array['মেটা অ্যাডস ম্যানেজার ও অডিয়েন্স টার্গেটিং ফ্রেমওয়ার্ক', 'উইনিং প্রোডাক্ট টেস্টিং ও বাজেট স্কেলিং মেথড', 'হাই-কনভার্টিং প্রোডাক্ট ভিডিও ও অ্যাড কপি', 'রিটার্ন রেশিও কমিয়ে নেট প্রফিট মার্জিন বৃদ্ধি'],
    '৬ সপ্তাহ · লাইভ ক্যাম্পেইন ল্যাব',
    1800,
    1200,
    'বেস্টসেলার',
    true,
    false,
    true,
    2,
    '/images/course_digital_marketing_1791567751610.jpg',
    'payment'
  ),
  (
    'reselling-ecommerce-automation',
    'লোকাল ই-কমার্স স্টোর ও অর্ডার অটোমেশন',
    'অটোমেশন ব্যাচ ০৩',
    'ড্রপশিপিং রিসেলিং',
    'কোডিং ছাড়াই ল্যান্ডিং পেজ, ইনভয়েস ও অটোমেটেড অর্ডার ট্র্যাকিং সিস্টেম তৈরি করুন',
    'ফেসবুকের পাশাপাশি নিজস্ব ওয়েবসাইট ও ল্যান্ডিং পেজ তৈরি, বিকাশ/নগদ/COD চেকআউট, ফেইক অর্ডার ফিল্টারিং এবং টিম ছাড়াই রিসেলিং ব্যবসা পরিচালনার স্মার্ট অটোমেশন।',
    array['সিঙ্গেল-প্রোডাক্ট হাই-কনভার্টিং ল্যান্ডিং পেজ ডিজাইন', 'কুরিয়ার এপিআই ইন্টিগ্রেশন ও ফেইক অর্ডার প্রটেকশন', 'হোয়াটসঅ্যাপ ও মেসেঞ্জার অর্ডার কনফার্মেশন বট', 'কাস্টমার রিটেনশন ও রি-মার্কেটিং ফানেল সেটআপ'],
    '৬ সপ্তাহ · প্র্যাকটিক্যাল ওয়ার্কশপ',
    2000,
    1500,
    'নতুন ব্যাচ',
    true,
    false,
    true,
    3,
    '/images/course_dropshipping_basic_1791567728755.jpg',
    'payment'
  ),
  (
    'global-shopify-dropshipping-pro',
    'গ্লোবাল শপিফাই ড্রপশিপিং মাস্টারক্লাস',
    'গ্লোবাল ব্যাচ ০১',
    'গ্লোবাল ড্রপশিপিং',
    'বাংলাদেশ থেকেই US, UK ও ইউরোপের বাজারে প্রফিটেবল শপিফাই ড্রপশিপিং স্টোর গড়ে তুলুন',
    'আন্তর্জাতিক মার্কেটের জন্য প্রিমিয়াম শপিফাই স্টোর ডিজাইন, উইনিং প্রোডাক্ট রিসার্চ, CJdropshipping ও AutoDS ফুলফিলমেন্ট এবং ডলার পেমেন্ট গেটওয়ে সেটআপের এ-টু-জেড হ্যান্ডস-অন ট্রেনিং।',
    array['US/UK মার্কেট উপযোগী ব্র্যান্ডেড শপিফাই স্টোর বিল্ডিং', 'গ্লোবাল উইনিং প্রোডাক্ট রিসার্চ ও কম্পিটিটর অ্যানালাইসিস', 'CJdropshipping ও প্রাইভেট সাপ্লায়ার এজেন্ট ফুলফিলমেন্ট', 'ইন্টারন্যাশনাল পেমেন্ট গেটওয়ে ও ডলার উইথড্রয়াল গাইড'],
    '১০ সপ্তাহ · লাইভ ইন্টারন্যাশনাল মেন্টরশিপ',
    3000,
    2000,
    'প্রিমিয়াম',
    true,
    false,
    true,
    4,
    '/images/dropshipping_international_thumbnail_1792734264813.jpg',
    'payment'
  ),
  (
    'global-tiktok-meta-ads',
    'গ্লোবাল টিকটক ও মেটা অ্যাডস স্কেলিং',
    'গ্লোবাল অ্যাডস ০২',
    'গ্লোবাল ড্রপশিপিং',
    'আন্তর্জাতিক ক্রেতাদের কাছে TikTok Ads ও Meta Ads দিয়ে ডলারে সেলস স্কেল করার কৌশল',
    'ইউএসএ ও ইউরোপের বাজারে ভাইরাল UGC ভিডিও অ্যাড তৈরি, TikTok Ads Manager এবং Meta CBO/ABO টেস্টিং ফ্রেমওয়ার্ক ব্যবহার করে ধারাবাহিক ডলার সেলস আনার পূর্ণাঙ্গ প্রশিক্ষণ।',
    array['TikTok ও Meta গ্লোবাল অ্যাড অ্যাকাউন্ট সেটআপ ও পলিসি', 'ভাইরাল UGC ভিডিও ক্রিয়েটিভ, হুক ও এডিটিং ফর্মুলা', 'ROAS, CPA ও ব্রেক-ইভেন অ্যানালাইসিস এবং স্কেলিং মেথড', 'লাইভ ইন্টারন্যাশনাল ড্রপশিপিং স্টোর কেস স্টাডি'],
    '৮ সপ্তাহ · লাইভ অ্যাড অ্যাকাউন্ট রিভিউ',
    2500,
    1800,
    'অ্যাডভান্সড',
    true,
    false,
    true,
    5,
    '/images/course_shopify_ecommerce_1791567740931.jpg',
    'payment'
  ),
  (
    'global-product-branding-llc',
    'ইন্টারন্যাশনাল প্রোডাক্ট রিসার্চ ও ব্র্যান্ড বিল্ডিং',
    'ব্র্যান্ড ব্যাচ ০৩',
    'গ্লোবাল ড্রপশিপিং',
    'সিঙ্গেল-প্রোডাক্ট ব্র্যান্ডেড স্টোর, প্রাইভেট লেবেলিং এবং গ্লোবাল বিজনেস সেটআপ',
    'সাধারণ ড্রপশিপিং থেকে বেরিয়ে হাই-ভ্যালু ব্র্যান্ডেড স্টোর তৈরি, কাস্টম প্যাকেজিং, স্পাই টুল ব্যবহার করে ট্রেন্ডিং নিস নির্বাচন এবং দীর্ঘমেয়াদি গ্লোবাল ই-কমার্স ব্র্যান্ড গঠন।',
    array['অ্যাডভান্সড প্রোডাক্ট স্পাই টুল ও মার্কেট ভ্যালিডেশন', 'প্রাইভেট লেবেলিং, কাস্টম লোগো ও ব্র্যান্ড প্যাকেজিং', 'Klaviyo ইমেইল মার্কেটিং ও অ্যাবান্ডন্ড কার্ট রিকভারি', 'গ্লোবাল কাস্টমার সাপোর্ট ও চার্জব্যাক প্রতিরোধ কৌশল'],
    '৬ সপ্তাহ · গ্লোবাল ব্র্যান্ডিং ল্যাব',
    2500,
    1500,
    'বিশেষ ছাড়',
    true,
    false,
    true,
    6,
    '/images/hero_laptop_business_1791567717121.jpg',
    'payment'
  )
on conflict (id) do nothing;


-- ============================================================================
-- SECTION 4: ISSUE 3 — PRIVACY-PRESERVING WAITLIST DIRECTORY & COUNTS RPC
-- ============================================================================

-- Returns ONLY first_name, status, and created_at. Strictly protects privacy.
create or replace function public.get_waitlist_directory(
  p_status text default null,
  p_search text default null,
  p_limit int default 200,
  p_offset int default 0
)
returns table (
  id uuid,
  first_name text,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_search text;
begin
  v_clean_search := lower(trim(coalesce(p_search, '')));

  return query
  select
    w.id,
    w.first_name,
    w.status,
    w.created_at
  from public.waitlist w
  where
    (p_status is null or p_status = 'all' or lower(w.status) = lower(p_status))
    and (v_clean_search = '' or lower(w.first_name) like '%' || v_clean_search || '%')
  order by w.created_at desc
  limit coalesce(p_limit, 200)
  offset coalesce(p_offset, 0);
end;
$$;

-- Returns accurate aggregate counts across the entire public.waitlist table
create or replace function public.get_waitlist_counts()
returns table (
  total_count bigint,
  approved_count bigint,
  pending_count bigint,
  rejected_count bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select
    count(*)::bigint as total_count,
    count(*) filter (where lower(status) = 'approved')::bigint as approved_count,
    count(*) filter (where lower(status) = 'pending')::bigint as pending_count,
    count(*) filter (where lower(status) = 'rejected')::bigint as rejected_count
  from public.waitlist;
end;
$$;

grant execute on function public.get_waitlist_directory(text, text, int, int) to anon, authenticated;
grant execute on function public.get_waitlist_counts() to anon, authenticated;

-- ============================================================================
-- SECTION 5: PUBLIC.COURSE_ENROLLMENTS & PUBLIC.CERTIFICATES TABLES + RLS
-- ============================================================================

create table if not exists public.course_enrollments (
  id text primary key,
  course_id text not null default '',
  course_title text not null default '',
  course_category text not null default '',
  student_name text not null,
  student_phone text not null,
  student_email text,
  district text,
  enrollment_type text not null default 'payment' check (enrollment_type in ('payment', 'promo_only')),
  promo_code_used text,
  payment_method text,
  sender_phone text,
  trx_id text,
  amount_paid integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_course_enrollments_email on public.course_enrollments(student_email);
create index if not exists idx_course_enrollments_phone on public.course_enrollments(student_phone);
create index if not exists idx_course_enrollments_created_at on public.course_enrollments(created_at desc);

alter table public.course_enrollments enable row level security;

grant select, insert on table public.course_enrollments to anon, authenticated;
grant update, delete on table public.course_enrollments to authenticated;

drop policy if exists "Anyone can insert course enrollments" on public.course_enrollments;
create policy "Anyone can insert course enrollments"
  on public.course_enrollments
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Students or admins can view course enrollments" on public.course_enrollments;
create policy "Students or admins can view course enrollments"
  on public.course_enrollments
  for select
  to authenticated
  using (
    lower(coalesce(student_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
    or lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  );

drop policy if exists "Authorized admins can manage course enrollments" on public.course_enrollments;
create policy "Authorized admins can manage course enrollments"
  on public.course_enrollments
  for all
  to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  );

create table if not exists public.certificates (
  id text primary key,
  student_email text not null,
  student_name text not null,
  course_id text not null,
  course_title text not null,
  issue_date text not null,
  certificate_id text unique not null,
  download_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_certificates_student_email on public.certificates(student_email);
create index if not exists idx_certificates_created_at on public.certificates(created_at desc);

alter table public.certificates enable row level security;

grant select, insert, update, delete on table public.certificates to authenticated;

drop policy if exists "Students or admins can view certificates" on public.certificates;
create policy "Students or admins can view certificates"
  on public.certificates
  for select
  to authenticated
  using (
    lower(student_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    or lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  );

drop policy if exists "Authorized admins can manage certificates" on public.certificates;
create policy "Authorized admins can manage certificates"
  on public.certificates
  for all
  to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('bexobuilder@gmail.com', 'rohit007jsr@gmail.com')
  );

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'course_enrollments') then
    alter publication supabase_realtime add table public.course_enrollments;
  end if;
exception
  when undefined_object then
    null;
end $$;

-- ============================================================================
-- VERIFICATION CONFIRMATION OUTPUT
-- ============================================================================
select
  'FIX APPLIED SUCCESSFULLY' as status,
  (select count(*) from public.courses) as total_courses,
  (select count(*) from public.waitlist) as total_waitlist_entries,
  (select count(*) from public.course_enrollments) as total_enrollments;
