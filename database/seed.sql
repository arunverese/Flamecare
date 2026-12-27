-- ============================================================================
-- Seed Data: Hyderabad Residential Gas-Pipeline Installation & Service App
-- ============================================================================
-- Note: For production, create the first admin via Google Sign-In and promote
-- their profile role to 'admin' via SQL Editor. The auth.users rows below are
-- deterministic local/staging placeholders.

-- 1. Business Settings (Singleton)
insert into public.business_settings (
  singleton_key,
  business_name,
  support_email,
  whatsapp_number,
  service_areas,
  support_hours,
  service_descriptions
)
values (
  true,
  'Deccan SafeLine GasPiping Hyderabad',
  'support@deccansafeline.in',
  '+919849012345',
  '[
    "Banjara Hills",
    "Jubilee Hills",
    "Gachibowli",
    "Madhapur",
    "Kondapur",
    "Kukatpally",
    "Miyapur",
    "Secunderabad",
    "Begumpet",
    "Manikonda",
    "Narsingi",
    "Kokapet"
  ]'::jsonb,
  'Mon–Sat, 9:00 AM – 7:00 PM IST',
  '{
    "new_installation": "Complete residential copper/GI gas pipeline installation with pressure testing and safety certification.",
    "site_assessment": "On-site engineering survey, routing plan, and safety compliance check for homes, villas, and apartments.",
    "service_support": "Leakage inspection, regulator/valve replacement, and periodic pipeline maintenance."
  }'::jsonb
)
on conflict (singleton_key) do update
set
  business_name = excluded.business_name,
  support_email = excluded.support_email,
  whatsapp_number = excluded.whatsapp_number,
  service_areas = excluded.service_areas,
  support_hours = excluded.support_hours,
  service_descriptions = excluded.service_descriptions;

-- 2. Placeholder Auth Users (triggers handle_new_user() -> creates profiles)
insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
values
  (
    '11111111-1111-4111-8111-111111111101',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'admin.hyd@deccansafeline.in',
    '',
    now(),
    '{"provider": "google", "providers": ["google"]}'::jsonb,
    '{"full_name": "Rameshwar Rao (Admin)", "email": "admin.hyd@deccansafeline.in"}'::jsonb,
    now() - interval '60 days',
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222201',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'ananya.reddy@example.com',
    '',
    now(),
    '{"provider": "google", "providers": ["google"]}'::jsonb,
    '{"full_name": "Ananya Reddy", "email": "ananya.reddy@example.com"}'::jsonb,
    now() - interval '45 days',
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'karthik.sharma@example.com',
    '',
    now(),
    '{"provider": "google", "providers": ["google"]}'::jsonb,
    '{"full_name": "Karthik Sharma", "email": "karthik.sharma@example.com"}'::jsonb,
    now() - interval '30 days',
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'farhan.siddiqui@example.com',
    '',
    now(),
    '{"provider": "google", "providers": ["google"]}'::jsonb,
    '{"full_name": "Farhan Siddiqui", "email": "farhan.siddiqui@example.com"}'::jsonb,
    now() - interval '15 days',
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222204',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'priya.nair@example.com',
    '',
    now(),
    '{"provider": "google", "providers": ["google"]}'::jsonb,
    '{"full_name": "Priya Nair", "email": "priya.nair@example.com"}'::jsonb,
    now() - interval '7 days',
    now()
  )
on conflict (id) do nothing;

-- Promote admin placeholder & enrich customer profile phones/preferences
update public.profiles
set role = 'admin',
    phone = '+919849012345',
    preferred_contact_method = 'whatsapp'
where id = '11111111-1111-4111-8111-111111111101';

update public.profiles
set phone = '+919848111001', preferred_contact_method = 'whatsapp'
where id = '22222222-2222-4222-8222-222222222201';

update public.profiles
set phone = '+919848111002', preferred_contact_method = 'phone'
where id = '22222222-2222-4222-8222-222222222202';

update public.profiles
set phone = '+919848111003', preferred_contact_method = 'email'
where id = '22222222-2222-4222-8222-222222222203';

update public.profiles
set phone = '+919848111004', preferred_contact_method = 'whatsapp'
where id = '22222222-2222-4222-8222-222222222204';

-- 3. Installation Requests across all 7 lifecycle statuses
insert into public.installation_requests (
  id, reference_number, customer_id, source, request_type, property_type,
  property_name, address, locality, city, message, preferred_contact_method,
  preferred_contact_time, contact_consent, status, submitted_at, contacted_at, follow_up_at
)
values
  -- 1) received
  (
    '33333333-3333-4333-8333-333333333301', 'PENDING', '22222222-2222-4222-8222-222222222204',
    'website', 'new_installation', 'apartment_flat', 'My Home Bhooja Block C',
    'Flat 1402, Block C, Raidurgam', 'Gachibowli', 'Hyderabad',
    'Need dual-outlet copper pipeline for kitchen hob and utility geyser.',
    'whatsapp', '10:00 AM - 1:00 PM', true, 'received',
    now() - interval '2 hours', null, null
  ),
  -- 2) under_review
  (
    '33333333-3333-4333-8333-333333333302', 'PENDING', '22222222-2222-4222-8222-222222222203',
    'website', 'site_assessment', 'villa', 'Palm Meadows Villa 42',
    'Villa 42, Kompally Main Road', 'Kompally', 'Hyderabad',
    'Requesting pre-renovation site assessment for concealed gas routing.',
    'email', '4:00 PM - 6:00 PM', true, 'under_review',
    now() - interval '1 day', null, null
  ),
  -- 3) contacted
  (
    '33333333-3333-4333-8333-333333333303', 'PENDING', '22222222-2222-4222-8222-222222222202',
    'whatsapp', 'service_support', 'independent_home', null,
    'H.No 8-2-293, Road No. 14', 'Banjara Hills', 'Hyderabad',
    'Annual pressure check and regulator inspection.',
    'phone', '11:00 AM - 2:00 PM', true, 'contacted',
    now() - interval '3 days', now() - interval '2 days 20 hours', now() + interval '1 day'
  ),
  -- 4) site_visit_scheduled
  (
    '33333333-3333-4333-8333-333333333304', 'PENDING', '22222222-2222-4222-8222-222222222201',
    'phone', 'new_installation', 'apartment_project', 'Aparna Sarovar Zenith',
    'Tower 4, Nallagandla', 'Nallagandla', 'Hyderabad',
    'Builder-level assessment for 12-unit wing.',
    'whatsapp', '10:30 AM', true, 'site_visit_scheduled',
    now() - interval '5 days', now() - interval '4 days 22 hours', now() + interval '2 days'
  ),
  -- 5) in_progress
  (
    '33333333-3333-4333-8333-333333333305', 'PENDING', '22222222-2222-4222-8222-222222222202',
    'referral', 'new_installation', 'villa', 'Jayabheri The Peak',
    'Plot 18, Puppalaguda', 'Manikonda', 'Hyderabad',
    'Concealed copper piping installation across ground and first floor.',
    'phone', 'Morning', true, 'in_progress',
    now() - interval '10 days', now() - interval '9 days 18 hours', null
  ),
  -- 6) completed (eligible for feedback)
  (
    '33333333-3333-4333-8333-333333333306', 'PENDING', '22222222-2222-4222-8222-222222222201',
    'website', 'new_installation', 'independent_home', 'Sri Sai Nivas',
    'Plot 77, Road No. 45', 'Jubilee Hills', 'Hyderabad',
    'Full exterior-to-kitchen gas line with shutoff valves.',
    'whatsapp', '5:00 PM - 7:00 PM', true, 'completed',
    now() - interval '20 days', now() - interval '19 days 21 hours', null
  ),
  -- 7) completed (second completed request for feedback sample)
  (
    '33333333-3333-4333-8333-333333333307', 'PENDING', '22222222-2222-4222-8222-222222222203',
    'manual', 'service_support', 'apartment_flat', 'Prestige High Fields',
    'Flat 905, Financial District', 'Gachibowli', 'Hyderabad',
    'Replaced old flexible hose with certified braided line.',
    'email', 'Anytime', true, 'completed',
    now() - interval '14 days', now() - interval '13 days 20 hours', null
  ),
  -- 8) closed
  (
    '33333333-3333-4333-8333-333333333308', 'PENDING', '22222222-2222-4222-8222-222222222204',
    'website', 'other', 'other', null,
    '12-1-508, Asif Nagar', 'Mehdipatnam', 'Hyderabad',
    'Customer postponed renovation to next quarter.',
    'whatsapp', 'Evening', true, 'closed',
    now() - interval '25 days', now() - interval '24 days 19 hours', null
  )
on conflict (id) do nothing;

-- 4. Sample Feedback (only on completed requests)
insert into public.feedback (
  id, request_id, customer_id, rating, comment, testimonial_consent, is_public, approved_by, approved_at
)
values
  (
    '44444444-4444-4444-8444-444444444401',
    '33333333-3333-4333-8333-333333333306',
    '22222222-2222-4222-8222-222222222201',
    5,
    'Clean copper routing, thorough pressure test, and punctual technicians in Jubilee Hills.',
    true,
    true,
    '11111111-1111-4111-8111-111111111101',
    now() - interval '12 days'
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '33333333-3333-4333-8444-444444444407',
    '22222222-2222-4222-8222-222222222203',
    4,
    'Quick service support and clear safety checklist. Would recommend.',
    false,
    false,
    null,
    null
  )
on conflict (id) do nothing;
