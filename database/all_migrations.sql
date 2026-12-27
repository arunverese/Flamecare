-- ============================================================================
-- Migration 0001: Core Schema, Functions, Triggers, and Indexes
-- Hyderabad Residential Gas-Pipeline Installation & Service Application
-- Note: No payment, billing, order, or subscription tables/fields are included.
-- ============================================================================

-- Extensions
create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- Utility Functions
-- ----------------------------------------------------------------------------

-- Normalize phone numbers (strip spaces, hyphens, parentheses; keep leading +)
create or replace function public.normalize_phone(raw_phone text)
returns text
language plpgsql
immutable
as $$
declare
  cleaned text;
begin
  if raw_phone is null then
    return null;
  end if;
  cleaned := btrim(raw_phone);
  if cleaned = '' then
    return null;
  end if;
  -- Keep optional leading + and digits only
  if left(cleaned, 1) = '+' then
    cleaned := '+' || regexp_replace(substring(cleaned from 2), '[^0-9]', '', 'g');
  else
    cleaned := regexp_replace(cleaned, '[^0-9]', '', 'g');
  end if;
  -- Normalize 10-digit Indian mobile numbers to +91
  if length(cleaned) = 10 and left(cleaned, 1) in ('6', '7', '8', '9') then
    cleaned := '+91' || cleaned;
  elsif length(cleaned) = 12 and left(cleaned, 2) = '91' then
    cleaned := '+' || cleaned;
  end if;
  return cleaned;
end;
$$;

-- Generic updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'user' check (role in ('user', 'admin')),
  full_name text check (full_name is null or char_length(btrim(full_name)) <= 120),
  email text check (
    email is null
    or email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$'
  ),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 1000),
  phone text check (phone is null or char_length(phone) between 7 and 20),
  preferred_contact_method text check (preferred_contact_method in ('whatsapp', 'phone', 'email')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- Normalize profile strings & phone on insert/update
create or replace function public.sanitize_profile()
returns trigger
language plpgsql
as $$
begin
  new.full_name := nullif(btrim(new.full_name), '');
  new.email := nullif(lower(btrim(new.email)), '');
  new.phone := public.normalize_phone(new.phone);
  return new;
end;
$$;

drop trigger if exists trg_profiles_sanitize on public.profiles;
create trigger trg_profiles_sanitize
  before insert or update on public.profiles
  for each row
  execute function public.sanitize_profile();

-- Stable admin check helper (SECURITY DEFINER with fixed search_path)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated, anon;

-- Prevent non-admins from elevating role or modifying identity email
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Allow privileged DB sessions / service_role (migrations, dashboard, Edge Functions)
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Permission denied: cannot modify role';
    end if;
    if new.email is distinct from old.email then
      raise exception 'Permission denied: email is managed by Google authentication';
    end if;
    if new.id is distinct from old.id then
      raise exception 'Permission denied: cannot modify id';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_protect_fields on public.profiles;
create trigger trg_profiles_protect_fields
  before update on public.profiles
  for each row
  execute function public.protect_profile_fields();

-- Trigger to create profile on Google OAuth sign-up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  extracted_name text;
  extracted_avatar text;
  extracted_email text;
begin
  extracted_name := coalesce(
    nullif(btrim(meta->>'full_name'), ''),
    nullif(btrim(meta->>'name'), '')
  );
  extracted_avatar := coalesce(
    nullif(btrim(meta->>'avatar_url'), ''),
    nullif(btrim(meta->>'picture'), '')
  );
  extracted_email := coalesce(
    nullif(lower(btrim(new.email)), ''),
    nullif(lower(btrim(meta->>'email')), '')
  );

  insert into public.profiles (
    id,
    role,
    full_name,
    email,
    avatar_url
  )
  values (
    new.id,
    case when extracted_email = 'flamecaresupport@gmail.com' then 'admin' else 'user' end,
    extracted_name,
    extracted_email,
    extracted_avatar
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. installation_requests
-- ----------------------------------------------------------------------------
create sequence if not exists public.installation_request_ref_seq start with 1 increment by 1;

create table if not exists public.installation_requests (
  id uuid primary key default gen_random_uuid(),
  reference_number text unique not null,
  customer_id uuid not null references public.profiles(id),
  source text not null default 'website' check (source in ('website', 'whatsapp', 'phone', 'referral', 'manual')),
  request_type text not null check (request_type in ('new_installation', 'site_assessment', 'service_support', 'other')),
  property_type text not null check (property_type in ('independent_home', 'villa', 'apartment_flat', 'apartment_project', 'other')),
  property_name text check (property_name is null or char_length(btrim(property_name)) <= 160),
  address text not null check (char_length(btrim(address)) between 5 and 500),
  locality text not null check (char_length(btrim(locality)) between 2 and 120),
  city text not null default 'Hyderabad' check (char_length(btrim(city)) between 2 and 80),
  message text check (message is null or char_length(btrim(message)) <= 2000),
  preferred_contact_method text check (preferred_contact_method in ('whatsapp', 'phone', 'email')),
  preferred_contact_time text check (preferred_contact_time is null or char_length(btrim(preferred_contact_time)) <= 80),
  contact_consent boolean not null default false check (contact_consent = true),
  status text not null default 'received' check (
    status in (
      'received',
      'under_review',
      'contacted',
      'site_visit_scheduled',
      'in_progress',
      'completed',
      'closed'
    )
  ),
  follow_up_at timestamptz,
  submitted_at timestamptz not null default now(),
  contacted_at timestamptz,
  last_status_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz null
);

create index if not exists idx_installation_requests_customer_id on public.installation_requests (customer_id);
create index if not exists idx_installation_requests_status on public.installation_requests (status);
create index if not exists idx_installation_requests_request_type on public.installation_requests (request_type);
create index if not exists idx_installation_requests_source on public.installation_requests (source);
create index if not exists idx_installation_requests_locality on public.installation_requests (locality);
create index if not exists idx_installation_requests_submitted_at_desc on public.installation_requests (submitted_at desc);

drop trigger if exists trg_installation_requests_updated_at on public.installation_requests;
create trigger trg_installation_requests_updated_at
  before update on public.installation_requests
  for each row
  execute function public.set_updated_at();

-- Server-side reference number generator & input sanitizer
create or replace function public.prepare_installation_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  seq_val bigint;
begin
  if tg_op = 'INSERT' then
    seq_val := nextval('public.installation_request_ref_seq');
    new.reference_number := 'HYD-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-' || lpad(seq_val::text, 6, '0');
    new.property_name := nullif(btrim(new.property_name), '');
    new.address := btrim(new.address);
    new.locality := btrim(new.locality);
    new.city := coalesce(nullif(btrim(new.city), ''), 'Hyderabad');
    new.message := nullif(btrim(new.message), '');
    new.preferred_contact_time := nullif(btrim(new.preferred_contact_time), '');
    new.submitted_at := coalesce(new.submitted_at, now());
    new.last_status_changed_at := now();
    if new.status = 'contacted' and new.contacted_at is null then
      new.contacted_at := now();
    end if;
    return new;
  end if;

  -- UPDATE
  if new.reference_number is distinct from old.reference_number then
    raise exception 'reference_number cannot be modified';
  end if;
  if new.customer_id is distinct from old.customer_id then
    raise exception 'customer_id cannot be modified';
  end if;
  if new.status is distinct from old.status then
    new.last_status_changed_at := now();
    if new.status = 'contacted' and old.contacted_at is null and new.contacted_at is null then
      new.contacted_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_installation_requests_prepare on public.installation_requests;
create trigger trg_installation_requests_prepare
  before insert or update on public.installation_requests
  for each row
  execute function public.prepare_installation_request();

-- ----------------------------------------------------------------------------
-- 3. request_attachments
-- ----------------------------------------------------------------------------
create table if not exists public.request_attachments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.installation_requests(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  storage_path text unique not null,
  original_filename text check (original_filename is null or char_length(original_filename) <= 255),
  mime_type text not null check (
    mime_type in (
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
      'image/heif',
      'application/pdf'
    )
  ),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  created_at timestamptz not null default now()
);

create index if not exists idx_request_attachments_request_id on public.request_attachments (request_id);

-- ----------------------------------------------------------------------------
-- 4. request_activity (Immutable audit timeline)
-- ----------------------------------------------------------------------------
create table if not exists public.request_activity (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.installation_requests(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  event_type text not null check (
    event_type in (
      'request_created',
      'status_changed',
      'admin_note_added',
      'follow_up_set',
      'attachment_uploaded',
      'feedback_submitted',
      'request_archived'
    )
  ),
  old_status text,
  new_status text,
  note text check (note is null or char_length(btrim(note)) <= 2000),
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_request_activity_request_created on public.request_activity (request_id, created_at);

-- Automatic activity logging triggers
create or replace function public.log_installation_request_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into public.request_activity (request_id, actor_id, event_type, new_status, note, is_internal)
    values (new.id, coalesce(v_actor, new.customer_id), 'request_created', new.status, 'Request created (' || new.source || ')', false);
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      insert into public.request_activity (request_id, actor_id, event_type, old_status, new_status, is_internal)
      values (new.id, v_actor, 'status_changed', old.status, new.status, false);
    end if;

    if new.follow_up_at is distinct from old.follow_up_at and new.follow_up_at is not null then
      insert into public.request_activity (request_id, actor_id, event_type, note, is_internal)
      values (new.id, v_actor, 'follow_up_set', 'Follow-up scheduled for ' || to_char(new.follow_up_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI TZ'), true);
    end if;

    if new.archived_at is distinct from old.archived_at and new.archived_at is not null then
      insert into public.request_activity (request_id, actor_id, event_type, note, is_internal)
      values (new.id, v_actor, 'request_archived', 'Request archived', true);
    end if;

    return new;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_installation_requests_activity on public.installation_requests;
create trigger trg_installation_requests_activity
  after insert or update on public.installation_requests
  for each row
  execute function public.log_installation_request_activity();

create or replace function public.log_attachment_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.request_activity (request_id, actor_id, event_type, note, is_internal)
  values (new.request_id, new.uploaded_by, 'attachment_uploaded', coalesce(new.original_filename, 'Attachment uploaded'), false);
  return new;
end;
$$;

drop trigger if exists trg_request_attachments_activity on public.request_attachments;
create trigger trg_request_attachments_activity
  after insert on public.request_attachments
  for each row
  execute function public.log_attachment_activity();

-- ----------------------------------------------------------------------------
-- 5. feedback
-- ----------------------------------------------------------------------------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.installation_requests(id) on delete cascade,
  customer_id uuid not null references public.profiles(id),
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(btrim(comment)) <= 2000),
  testimonial_consent boolean not null default false,
  is_public boolean not null default false,
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_feedback_customer_id on public.feedback (customer_id);
create index if not exists idx_feedback_public_consent on public.feedback (is_public, testimonial_consent);

drop trigger if exists trg_feedback_updated_at on public.feedback;
create trigger trg_feedback_updated_at
  before update on public.feedback
  for each row
  execute function public.set_updated_at();

-- Enforce feedback rules on insert & moderation immutability on update
create or replace function public.guard_feedback()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  req_owner uuid;
  req_status text;
begin
  if tg_op = 'INSERT' then
    select customer_id, status into req_owner, req_status
    from public.installation_requests
    where id = new.request_id;

    if req_owner is null then
      raise exception 'Installation request not found';
    end if;
    if req_owner is distinct from new.customer_id then
      raise exception 'Feedback can only be submitted by the request owner';
    end if;
    if req_status <> 'completed' then
      raise exception 'Feedback can only be submitted after the request status is completed';
    end if;

    new.comment := nullif(btrim(new.comment), '');
    -- Force moderation fields to false/null on initial submission
    new.is_public := false;
    new.approved_by := null;
    new.approved_at := null;
    return new;
  end if;

  -- UPDATE (admin moderation only): preserve customer original wording & rating
  if new.request_id is distinct from old.request_id
     or new.customer_id is distinct from old.customer_id
     or new.rating is distinct from old.rating
     or new.comment is distinct from old.comment
     or new.testimonial_consent is distinct from old.testimonial_consent then
    raise exception 'Original customer feedback content cannot be altered';
  end if;

  if new.is_public = true and not new.testimonial_consent then
    raise exception 'Cannot publish feedback without customer testimonial_consent';
  end if;

  if new.is_public = true and old.is_public = false then
    new.approved_by := coalesce(new.approved_by, auth.uid());
    new.approved_at := coalesce(new.approved_at, now());
  elsif new.is_public = false then
    new.approved_by := null;
    new.approved_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_feedback_guard on public.feedback;
create trigger trg_feedback_guard
  before insert or update on public.feedback
  for each row
  execute function public.guard_feedback();

create or replace function public.log_feedback_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.request_activity (request_id, actor_id, event_type, note, is_internal)
  values (new.request_id, new.customer_id, 'feedback_submitted', 'Customer submitted rating ' || new.rating || '/5', false);
  return new;
end;
$$;

drop trigger if exists trg_feedback_activity on public.feedback;
create trigger trg_feedback_activity
  after insert on public.feedback
  for each row
  execute function public.log_feedback_activity();

-- ----------------------------------------------------------------------------
-- 6. general_enquiries
-- ----------------------------------------------------------------------------
create table if not exists public.general_enquiries (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  email text check (
    email is null
    or email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$'
  ),
  phone text check (phone is null or char_length(phone) between 7 and 20),
  message text not null check (char_length(btrim(message)) between 5 and 2000),
  status text not null default 'new' check (status in ('new', 'reviewed', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_general_enquiries_status_created on public.general_enquiries (status, created_at desc);

drop trigger if exists trg_general_enquiries_updated_at on public.general_enquiries;
create trigger trg_general_enquiries_updated_at
  before update on public.general_enquiries
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. business_settings (singleton)
-- ----------------------------------------------------------------------------
create table if not exists public.business_settings (
  id uuid primary key default gen_random_uuid(),
  singleton_key boolean not null default true unique check (singleton_key = true),
  business_name text not null check (char_length(btrim(business_name)) between 2 and 160),
  support_email text not null check (support_email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$'),
  whatsapp_number text not null check (char_length(whatsapp_number) between 7 and 20),
  service_areas jsonb not null default '[]'::jsonb,
  support_hours text check (support_hours is null or char_length(support_hours) <= 200),
  service_descriptions jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_business_settings_updated_at on public.business_settings;
create trigger trg_business_settings_updated_at
  before update on public.business_settings
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Operational & Security Support Tables (Rate Limits & Export Audit)
-- ----------------------------------------------------------------------------
create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  request_count integer not null default 1
);

create table if not exists public.export_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id),
  filters jsonb not null default '{}'::jsonb,
  row_count integer not null default 0,
  created_at timestamptz not null default now()
);
-- ============================================================================
-- Migration 0002: Row Level Security Policies, Public Views, and Admin RPCs
-- ============================================================================

-- Enable RLS on all exposed tables
alter table public.profiles enable row level security;
alter table public.installation_requests enable row level security;
alter table public.request_attachments enable row level security;
alter table public.request_activity enable row level security;
alter table public.feedback enable row level security;
alter table public.general_enquiries enable row level security;
alter table public.business_settings enable row level security;
alter table public.rate_limits enable row level security;
alter table public.export_audit_logs enable row level security;

-- ----------------------------------------------------------------------------
-- 1. profiles policies
-- ----------------------------------------------------------------------------
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- ----------------------------------------------------------------------------
-- 2. installation_requests policies
-- ----------------------------------------------------------------------------
drop policy if exists "requests_select_own_or_admin" on public.installation_requests;
create policy "requests_select_own_or_admin"
  on public.installation_requests for select
  to authenticated
  using (customer_id = auth.uid() or public.is_admin());

-- Customers can create requests for themselves only (website source, initial status 'received')
drop policy if exists "requests_insert_own_or_admin" on public.installation_requests;
create policy "requests_insert_own_or_admin"
  on public.installation_requests for insert
  to authenticated
  with check (
    public.is_admin()
    or (
      customer_id = auth.uid()
      and source = 'website'
      and status = 'received'
      and follow_up_at is null
      and archived_at is null
      and contact_consent = true
    )
  );

-- Only admins can update operational request fields; customers cannot alter submitted requests
drop policy if exists "requests_update_admin_only" on public.installation_requests;
create policy "requests_update_admin_only"
  on public.installation_requests for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 3. request_attachments policies
-- ----------------------------------------------------------------------------
drop policy if exists "attachments_select_own_request_or_admin" on public.request_attachments;
create policy "attachments_select_own_request_or_admin"
  on public.request_attachments for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.installation_requests r
      where r.id = request_attachments.request_id
        and r.customer_id = auth.uid()
    )
  );

drop policy if exists "attachments_insert_own_request_or_admin" on public.request_attachments;
create policy "attachments_insert_own_request_or_admin"
  on public.request_attachments for insert
  to authenticated
  with check (
    public.is_admin()
    or (
      uploaded_by = auth.uid()
      and exists (
        select 1 from public.installation_requests r
        where r.id = request_attachments.request_id
          and r.customer_id = auth.uid()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 4. request_activity policies (immutable audit timeline)
-- ----------------------------------------------------------------------------
drop policy if exists "activity_select_own_non_internal_or_admin" on public.request_activity;
create policy "activity_select_own_non_internal_or_admin"
  on public.request_activity for select
  to authenticated
  using (
    public.is_admin()
    or (
      is_internal = false
      and event_type <> 'admin_note_added'
      and exists (
        select 1 from public.installation_requests r
        where r.id = request_activity.request_id
          and r.customer_id = auth.uid()
      )
    )
  );

-- Only admins can manually insert activity records (e.g. internal notes); triggers handle automatic events
drop policy if exists "activity_insert_admin_only" on public.request_activity;
create policy "activity_insert_admin_only"
  on public.request_activity for insert
  to authenticated
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. feedback policies
-- ----------------------------------------------------------------------------
drop policy if exists "feedback_select_own_or_admin" on public.feedback;
create policy "feedback_select_own_or_admin"
  on public.feedback for select
  to authenticated
  using (customer_id = auth.uid() or public.is_admin());

drop policy if exists "feedback_insert_own_completed_request" on public.feedback;
create policy "feedback_insert_own_completed_request"
  on public.feedback for insert
  to authenticated
  with check (
    customer_id = auth.uid()
    and is_public = false
    and approved_by is null
    and approved_at is null
    and exists (
      select 1 from public.installation_requests r
      where r.id = feedback.request_id
        and r.customer_id = auth.uid()
        and r.status = 'completed'
    )
  );

drop policy if exists "feedback_update_admin_moderation_only" on public.feedback;
create policy "feedback_update_admin_moderation_only"
  on public.feedback for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 6. general_enquiries policies
-- ----------------------------------------------------------------------------
-- No direct public/anon or user INSERT policy: must go through rate-limited Edge Function
drop policy if exists "enquiries_select_admin_only" on public.general_enquiries;
create policy "enquiries_select_admin_only"
  on public.general_enquiries for select
  to authenticated
  using (public.is_admin());

drop policy if exists "enquiries_update_admin_only" on public.general_enquiries;
create policy "enquiries_update_admin_only"
  on public.general_enquiries for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. business_settings policies
-- ----------------------------------------------------------------------------
drop policy if exists "business_settings_select_admin_only" on public.business_settings;
create policy "business_settings_select_admin_only"
  on public.business_settings for select
  to authenticated
  using (public.is_admin());

drop policy if exists "business_settings_insert_admin_only" on public.business_settings;
create policy "business_settings_insert_admin_only"
  on public.business_settings for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "business_settings_update_admin_only" on public.business_settings;
create policy "business_settings_update_admin_only"
  on public.business_settings for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 8. export_audit_logs policies (rate_limits has no policies -> service_role only)
-- ----------------------------------------------------------------------------
drop policy if exists "export_audit_logs_select_admin_only" on public.export_audit_logs;
create policy "export_audit_logs_select_admin_only"
  on public.export_audit_logs for select
  to authenticated
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- Public Safe Views
-- ----------------------------------------------------------------------------

-- Public approved testimonials (no PII exposed)
create or replace view public.public_testimonials
with (security_invoker = false)
as
select
  f.id,
  f.rating,
  f.comment,
  coalesce(nullif(split_part(p.full_name, ' ', 1), ''), 'Verified Customer') as display_name,
  r.locality,
  r.property_type,
  f.approved_at,
  f.created_at
from public.feedback f
join public.installation_requests r on r.id = f.request_id
join public.profiles p on p.id = f.customer_id
where f.is_public = true
  and f.testimonial_consent = true;

grant select on public.public_testimonials to anon, authenticated;

-- Public non-sensitive business settings
create or replace view public.public_business_settings
with (security_invoker = false)
as
select
  business_name,
  support_email,
  whatsapp_number,
  service_areas,
  support_hours,
  service_descriptions,
  updated_at
from public.business_settings
limit 1;

grant select on public.public_business_settings to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Admin Operational & Analytics RPCs
-- ----------------------------------------------------------------------------

-- Secure role assignment (admin-only)
create or replace function public.admin_set_user_role(
  target_user_id uuid,
  new_role text
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_profile public.profiles;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin role required';
  end if;

  if new_role not in ('user', 'admin') then
    raise exception 'Invalid role: must be user or admin';
  end if;

  if target_user_id = auth.uid() and new_role <> 'admin' then
    raise exception 'Admins cannot demote themselves';
  end if;

  update public.profiles
  set role = new_role
  where id = target_user_id
  returning * into updated_profile;

  if updated_profile.id is null then
    raise exception 'Target profile not found';
  end if;

  return updated_profile;
end;
$$;

revoke all on function public.admin_set_user_role(uuid, text) from public;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;

-- Add internal or customer-visible note to request_activity (admin-only)
create or replace function public.admin_add_request_note(
  p_request_id uuid,
  p_note text,
  p_is_internal boolean default true
)
returns public.request_activity
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.request_activity;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin role required';
  end if;

  if p_note is null or char_length(btrim(p_note)) = 0 then
    raise exception 'Note cannot be empty';
  end if;

  insert into public.request_activity (
    request_id,
    actor_id,
    event_type,
    note,
    is_internal
  )
  values (
    p_request_id,
    auth.uid(),
    'admin_note_added',
    btrim(p_note),
    coalesce(p_is_internal, true)
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admin_add_request_note(uuid, text, boolean) from public;
grant execute on function public.admin_add_request_note(uuid, text, boolean) to authenticated;

-- Parameterized Admin Analytics Summary
create or replace function public.admin_get_analytics_summary(
  p_start_date timestamptz default (now() - interval '30 days'),
  p_end_date timestamptz default now()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total_requests bigint;
  v_range_created bigint;
  v_range_completed bigint;
  v_avg_first_response_hours numeric;
  v_avg_rating numeric;
  v_by_status jsonb;
  v_by_type jsonb;
  v_by_source jsonb;
  v_by_locality jsonb;
  v_recent_requests jsonb;
  v_recent_feedback jsonb;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin role required';
  end if;

  select count(*) into v_total_requests
  from public.installation_requests
  where archived_at is null;

  select count(*) into v_range_created
  from public.installation_requests
  where submitted_at >= p_start_date
    and submitted_at <= p_end_date;

  select count(*) into v_range_completed
  from public.installation_requests
  where status = 'completed'
    and last_status_changed_at >= p_start_date
    and last_status_changed_at <= p_end_date;

  -- Average first-response time in hours, only where contacted_at is recorded
  select round(avg(extract(epoch from (contacted_at - submitted_at)) / 3600.0)::numeric, 2)
  into v_avg_first_response_hours
  from public.installation_requests
  where contacted_at is not null
    and contacted_at >= submitted_at
    and submitted_at >= p_start_date
    and submitted_at <= p_end_date;

  select round(avg(rating)::numeric, 2) into v_avg_rating
  from public.feedback;

  select coalesce(jsonb_object_agg(status, cnt), '{}'::jsonb) into v_by_status
  from (
    select status, count(*) as cnt
    from public.installation_requests
    where archived_at is null
    group by status
  ) s;

  select coalesce(jsonb_object_agg(request_type, cnt), '{}'::jsonb) into v_by_type
  from (
    select request_type, count(*) as cnt
    from public.installation_requests
    where archived_at is null
    group by request_type
  ) t;

  select coalesce(jsonb_object_agg(source, cnt), '{}'::jsonb) into v_by_source
  from (
    select source, count(*) as cnt
    from public.installation_requests
    where archived_at is null
    group by source
  ) src;

  select coalesce(jsonb_agg(jsonb_build_object('locality', locality, 'count', cnt) order by cnt desc), '[]'::jsonb)
  into v_by_locality
  from (
    select locality, count(*) as cnt
    from public.installation_requests
    where archived_at is null
    group by locality
  ) loc;

  select coalesce(jsonb_agg(row_to_json(r)), '[]'::jsonb) into v_recent_requests
  from (
    select id, reference_number, request_type, property_type, locality, status, source, submitted_at
    from public.installation_requests
    order by submitted_at desc
    limit 10
  ) r;

  select coalesce(jsonb_agg(row_to_json(fb)), '[]'::jsonb) into v_recent_feedback
  from (
    select f.id, f.request_id, r.reference_number, f.rating, f.comment, f.testimonial_consent, f.is_public, f.created_at
    from public.feedback f
    join public.installation_requests r on r.id = f.request_id
    order by f.created_at desc
    limit 10
  ) fb;

  return jsonb_build_object(
    'date_range', jsonb_build_object('start', p_start_date, 'end', p_end_date),
    'total_requests', v_total_requests,
    'requests_created_in_range', v_range_created,
    'completed_requests_in_range', v_range_completed,
    'avg_first_response_hours', v_avg_first_response_hours,
    'avg_feedback_rating', v_avg_rating,
    'requests_by_status', v_by_status,
    'requests_by_type', v_by_type,
    'requests_by_source', v_by_source,
    'requests_by_locality', v_by_locality,
    'recent_requests', v_recent_requests,
    'recent_feedback', v_recent_feedback
  );
end;
$$;

revoke all on function public.admin_get_analytics_summary(timestamptz, timestamptz) from public;
grant execute on function public.admin_get_analytics_summary(timestamptz, timestamptz) to authenticated;

-- Privacy export helper (admin-only)
create or replace function public.admin_export_customer_data(p_customer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile jsonb;
  v_requests jsonb;
  v_feedback jsonb;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin role required';
  end if;

  select row_to_json(p)::jsonb into v_profile
  from public.profiles p where p.id = p_customer_id;

  select coalesce(jsonb_agg(row_to_json(r)), '[]'::jsonb) into v_requests
  from public.installation_requests r where r.customer_id = p_customer_id;

  select coalesce(jsonb_agg(row_to_json(f)), '[]'::jsonb) into v_feedback
  from public.feedback f where f.customer_id = p_customer_id;

  return jsonb_build_object(
    'exported_at', now(),
    'profile', v_profile,
    'installation_requests', v_requests,
    'feedback', v_feedback
  );
end;
$$;

revoke all on function public.admin_export_customer_data(uuid) from public;
grant execute on function public.admin_export_customer_data(uuid) to authenticated;
-- ============================================================================
-- Migration 0003: Private Storage Bucket & RLS Policies for request-attachments
-- ============================================================================

-- Create private bucket with 10 MB file size limit and allowed MIME types
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'request-attachments',
  'request-attachments',
  false,
  10485760, -- 10 MB
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Path convention: <request_id>/<uuid>-<sanitized_filename>
-- Storage object owner or admin read policy (for signed URLs)
drop policy if exists "storage_attachments_select_own_or_admin" on storage.objects;
create policy "storage_attachments_select_own_or_admin"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'request-attachments'
    and (
      public.is_admin()
      or exists (
        select 1
        from public.installation_requests r
        where r.id::text = split_part(name, '/', 1)
          and r.customer_id = auth.uid()
      )
    )
  );

-- Upload policy: authenticated users can upload only under their own request_id folder
-- and cannot upload executable extensions
drop policy if exists "storage_attachments_insert_own_or_admin" on storage.objects;
create policy "storage_attachments_insert_own_or_admin"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'request-attachments'
    and lower(name) !~ '\.(exe|bat|cmd|sh|js|mjs|cjs|msi|dll|scr|ps1|vbs|jar|com|pif|php|py|rb|pl)$'
    and (
      public.is_admin()
      or exists (
        select 1
        from public.installation_requests r
        where r.id::text = split_part(name, '/', 1)
          and r.customer_id = auth.uid()
      )
    )
  );

-- Delete policy: admins only (customers cannot delete audit attachments)
drop policy if exists "storage_attachments_delete_admin_only" on storage.objects;
create policy "storage_attachments_delete_admin_only"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'request-attachments'
    and public.is_admin()
  );

-- Ensure primary admin email has admin role if already registered
insert into public.profiles (id, role, full_name, email, avatar_url)
select
  u.id,
  case when lower(u.email) = 'flamecaresupport@gmail.com' then 'admin'::public.user_role else 'user'::public.user_role end,
  coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
  lower(u.email),
  coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture')
from auth.users u
on conflict (id) do nothing;

update public.profiles set role = 'admin' where lower(email) = 'flamecaresupport@gmail.com';

-- Table & sequence privileges for authenticated users (RLS enforces row-level rules)
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.installation_requests to authenticated;
grant select, insert on public.request_attachments to authenticated;
grant select, insert on public.request_activity to authenticated;
grant select, insert, update on public.feedback to authenticated;
grant select, update on public.general_enquiries to authenticated;
grant select, update on public.business_settings to authenticated;
grant select on public.export_audit_logs to authenticated;
grant usage, select on sequence public.installation_request_ref_seq to authenticated;

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid() and role = 'user');
