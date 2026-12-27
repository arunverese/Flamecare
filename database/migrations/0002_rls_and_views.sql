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
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- ----------------------------------------------------------------------------
-- 2. installation_requests policies
-- ----------------------------------------------------------------------------
create policy "requests_select_own_or_admin"
  on public.installation_requests for select
  to authenticated
  using (customer_id = auth.uid() or public.is_admin());

-- Customers can create requests for themselves only (website source, initial status 'received')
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
create policy "requests_update_admin_only"
  on public.installation_requests for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 3. request_attachments policies
-- ----------------------------------------------------------------------------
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
create policy "activity_insert_admin_only"
  on public.request_activity for insert
  to authenticated
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. feedback policies
-- ----------------------------------------------------------------------------
create policy "feedback_select_own_or_admin"
  on public.feedback for select
  to authenticated
  using (customer_id = auth.uid() or public.is_admin());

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

create policy "feedback_update_admin_moderation_only"
  on public.feedback for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 6. general_enquiries policies
-- ----------------------------------------------------------------------------
-- No direct public/anon or user INSERT policy: must go through rate-limited Edge Function
create policy "enquiries_select_admin_only"
  on public.general_enquiries for select
  to authenticated
  using (public.is_admin());

create policy "enquiries_update_admin_only"
  on public.general_enquiries for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. business_settings policies
-- ----------------------------------------------------------------------------
create policy "business_settings_select_admin_only"
  on public.business_settings for select
  to authenticated
  using (public.is_admin());

create policy "business_settings_insert_admin_only"
  on public.business_settings for insert
  to authenticated
  with check (public.is_admin());

create policy "business_settings_update_admin_only"
  on public.business_settings for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 8. export_audit_logs policies (rate_limits has no policies -> service_role only)
-- ----------------------------------------------------------------------------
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
