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
create table public.profiles (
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
    'user',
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

create table public.installation_requests (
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

create index idx_installation_requests_customer_id on public.installation_requests (customer_id);
create index idx_installation_requests_status on public.installation_requests (status);
create index idx_installation_requests_request_type on public.installation_requests (request_type);
create index idx_installation_requests_source on public.installation_requests (source);
create index idx_installation_requests_locality on public.installation_requests (locality);
create index idx_installation_requests_submitted_at_desc on public.installation_requests (submitted_at desc);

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

create trigger trg_installation_requests_prepare
  before insert or update on public.installation_requests
  for each row
  execute function public.prepare_installation_request();

-- ----------------------------------------------------------------------------
-- 3. request_attachments
-- ----------------------------------------------------------------------------
create table public.request_attachments (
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

create index idx_request_attachments_request_id on public.request_attachments (request_id);

-- ----------------------------------------------------------------------------
-- 4. request_activity (Immutable audit timeline)
-- ----------------------------------------------------------------------------
create table public.request_activity (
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

create index idx_request_activity_request_created on public.request_activity (request_id, created_at);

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

create trigger trg_request_attachments_activity
  after insert on public.request_attachments
  for each row
  execute function public.log_attachment_activity();

-- ----------------------------------------------------------------------------
-- 5. feedback
-- ----------------------------------------------------------------------------
create table public.feedback (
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

create index idx_feedback_customer_id on public.feedback (customer_id);
create index idx_feedback_public_consent on public.feedback (is_public, testimonial_consent);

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

create trigger trg_feedback_activity
  after insert on public.feedback
  for each row
  execute function public.log_feedback_activity();

-- ----------------------------------------------------------------------------
-- 6. general_enquiries
-- ----------------------------------------------------------------------------
create table public.general_enquiries (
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

create index idx_general_enquiries_status_created on public.general_enquiries (status, created_at desc);

create trigger trg_general_enquiries_updated_at
  before update on public.general_enquiries
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. business_settings (singleton)
-- ----------------------------------------------------------------------------
create table public.business_settings (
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

create trigger trg_business_settings_updated_at
  before update on public.business_settings
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Operational & Security Support Tables (Rate Limits & Export Audit)
-- ----------------------------------------------------------------------------
create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  request_count integer not null default 1
);

create table public.export_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id),
  filters jsonb not null default '{}'::jsonb,
  row_count integer not null default 0,
  created_at timestamptz not null default now()
);
