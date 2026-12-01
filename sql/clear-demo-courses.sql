-- ============================================================================
-- SQL Command to Wipe the 3 Demo Courses from your Supabase Database
-- Run this in your Supabase Dashboard: SQL Editor -> New Query -> Run
-- ============================================================================

-- Option 1: Delete only the 3 initial demo courses:
DELETE FROM public.courses 
WHERE id IN (
  'sakku-batch-1',
  'digital-marketing-growth',
  'shopify-ecommerce-pro'
);

-- Option 2: Or if you want to completely empty the courses table:
-- TRUNCATE TABLE public.courses;
