# Backend Setup Guide — Hyderabad Gas Pipeline App

> **Important Note on Lovable & `AGENTS.md`:**
> Per `AGENTS.md`, `supabase/migrations/` is managed by Lovable and must not be edited directly by hand. Therefore, the complete SQL migrations and seed data have been placed in `docs/supabase/migrations/` and `docs/supabase/seed.sql` so you can apply them through Lovable or the Supabase SQL Editor.

## 1. Supabase Project & Schema Setup

1. Create or open your Supabase project.
2. Apply the SQL migrations in order via Lovable or Supabase Dashboard **SQL Editor**:
   1. [0001_core_schema.sql](file:///Users/mac/Downloads/shravan%20projects/curio-motion-studio-main/docs/supabase/migrations/0001_core_schema.sql)
   2. [0002_rls_and_views.sql](file:///Users/mac/Downloads/shravan%20projects/curio-motion-studio-main/docs/supabase/migrations/0002_rls_and_views.sql)
   3. [0003_storage_bucket_and_policies.sql](file:///Users/mac/Downloads/shravan%20projects/curio-motion-studio-main/docs/supabase/migrations/0003_storage_bucket_and_policies.sql)
3. (Optional for staging/local) Run [seed.sql](file:///Users/mac/Downloads/shravan%20projects/curio-motion-studio-main/docs/supabase/seed.sql) to populate sample users, all 7 request statuses, feedback, and `business_settings`.

## 2. Google-Only Authentication Configuration

1. In Google Cloud Console, create an **OAuth 2.0 Client ID** (Web application).
   - Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`
2. In Supabase Dashboard → **Authentication → Providers**:
   - Enable **Google** and paste the Client ID and Client Secret.
   - **Disable** Email/Password, Phone, and Anonymous sign-ins so Google is the only enabled sign-in method.
3. In **Authentication → URL Configuration**:
   - Site URL: `https://your-production-domain.com`
   - Redirect URLs:
     - `http://localhost:5173/auth/callback`
     - `https://your-production-domain.com/auth/callback`

## 3. Secure Admin Bootstrap

1. Sign in to the web app once using **Google Sign-In** with the primary administrator's Google account.
2. `handle_new_user()` automatically creates a `profiles` row with `role = 'user'`.
3. Promote that first admin in the Supabase SQL Editor:
   ```sql
   update public.profiles
   set role = 'admin'
   where email = 'your-admin@gmail.com';
   ```
4. All subsequent role changes must be performed by an authenticated admin via `admin_set_user_role(target_user_id, new_role)`.

## 4. Environment Variables & Edge Function Secrets

### Frontend (`.env.local` / Production Hosting)
```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-key>
VITE_TURNSTILE_SITE_KEY=<your-cloudflare-turnstile-site-key>
```

### Edge Functions (Supabase Secrets)
Set via `supabase secrets set ...`:
| Variable | Required | Purpose |
|---|---|---|
| `SUPABASE_URL` | Auto | Supabase project URL |
| `SUPABASE_ANON_KEY` | Auto | Public anon key for JWT verification |
| `SUPABASE_SERVICE_ROLE_KEY` | Auto | Privileged DB/Storage access inside Edge Functions |
| `RESEND_API_KEY` | Yes (prod) | Transactional email provider API key |
| `NOTIFICATION_FROM_EMAIL` | Yes | Verified sender address (e.g. `notifications@deccansafeline.in`) |
| `CAPTCHA_SECRET_KEY` | Yes (prod) | Cloudflare Turnstile secret key for `submit-general-enquiry` |
| `INTERNAL_WEBHOOK_SECRET` | Recommended | Shared secret for Database Webhooks calling notification functions |
| `ADMIN_DASHBOARD_URL` | Recommended | Link included in `notify-feedback-received` emails |
| `ADMIN_FALLBACK_EMAIL` | Optional | Fallback email if `business_settings` is empty |
| `ALLOWED_ORIGIN` | Recommended | Production frontend origin for CORS |
| `ALLOW_DEV_BYPASS` | Local only | Set `true` only locally to bypass CAPTCHA when no secret is set |

## 5. Deploy Edge Functions

```bash
supabase functions deploy submit-general-enquiry --no-verify-jwt
supabase functions deploy notify-new-installation-request
supabase functions deploy notify-feedback-received
supabase functions deploy admin-create-request
supabase functions deploy admin-export-requests
supabase functions deploy manage-request-attachment
```

## 6. Regenerating TypeScript Types

Once linked to your Supabase project:
```bash
supabase gen types typescript --linked > src/types/database.types.ts
```
