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
create policy "storage_attachments_delete_admin_only"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'request-attachments'
    and public.is_admin()
  );
