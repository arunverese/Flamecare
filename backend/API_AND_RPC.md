# API, RPC, and Edge Functions Documentation

> **Critical Scope Note:** This backend intentionally excludes all payment, billing, order, invoice, checkout, refund, and subscription endpoints or tables.

## 1. Edge Functions

Base URL: `https://<project-ref>.supabase.co/functions/v1`

### 1.1 `POST /submit-general-enquiry` (Public)
Rate-limited (5 requests / 15 min per IP/device) public contact form endpoint with CAPTCHA verification.

**Request:**
```json
{
  "full_name": "Srinivas Rao",
  "email": "srinivas@example.com",
  "phone": "9848012345",
  "message": "Need a quote for a 3BHK apartment in Kondapur.",
  "captcha_token": "<turnstile-token>"
}
```

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Thank you. Your enquiry has been received."
}
```

**Error Responses:** `400` (validation/CAPTCHA), `429` (rate limit with `Retry-After` header).

---

### 1.2 `POST /notify-new-installation-request` (Authenticated / Webhook)
Sends an internal email notification to `business_settings.support_email` when a new `installation_requests` row is created.

**Headers:** `Authorization: Bearer <user-jwt>` OR `x-webhook-secret: <INTERNAL_WEBHOOK_SECRET>`

**Request:**
```json
{
  "request_id": "33333333-3333-4333-8333-333333333301"
}
```

**Response (`200 OK`):**
```json
{
  "notified": true,
  "reference_number": "HYD-2026-000001"
}
```

---

### 1.3 `POST /notify-feedback-received` (Authenticated / Webhook)
Notifies the support/admin email when a customer submits feedback on a completed request.

**Request:**
```json
{
  "feedback_id": "44444444-4444-4444-8444-444444444401"
}
```

**Response (`200 OK`):**
```json
{
  "notified": true
}
```

---

### 1.4 `POST /admin-create-request` (Admin Only)
Creates a request received via WhatsApp, phone, referral, or manual intake. Server-side validates `profiles.role = 'admin'`, generates `reference_number`, logs `request_activity`, and optionally notifies the customer.

**Headers:** `Authorization: Bearer <admin-jwt>`

**Request (new customer):**
```json
{
  "source": "whatsapp",
  "request_type": "new_installation",
  "property_type": "villa",
  "property_name": "Whisper Valley Villa 12",
  "address": "Plot 12, Tolichowki Road",
  "locality": "Jubilee Hills",
  "city": "Hyderabad",
  "message": "Customer messaged on WhatsApp for site visit.",
  "preferred_contact_method": "whatsapp",
  "preferred_contact_time": "11:00 AM",
  "contact_consent": true,
  "notify_customer": true,
  "customer": {
    "full_name": "Meera Kulkarni",
    "email": "meera@example.com",
    "phone": "+919848555111",
    "preferred_contact_method": "whatsapp"
  }
}
```

**Response (`201 Created`):**
```json
{
  "request": {
    "id": "...",
    "reference_number": "HYD-2026-000009",
    "status": "received",
    "source": "whatsapp"
  },
  "customer_notified": true
}
```

---

### 1.5 `POST /admin-export-requests` (Admin Only)
Exports filtered `installation_requests` as CSV (excluding unnecessary profile PII), rate-limited to 10 exports / 10 min, and logged in `export_audit_logs`.

**Headers:** `Authorization: Bearer <admin-jwt>`

**Request:**
```json
{
  "status": "completed",
  "locality": "Gachibowli",
  "start_date": "2026-01-01T00:00:00Z",
  "end_date": "2026-12-31T23:59:59Z"
}
```

**Response (`200 OK`, `text/csv`):** Downloadable CSV attachment.

---

### 1.6 `POST /manage-request-attachment` (Authenticated Owner or Admin)
Validates MIME type (`image/*`, `application/pdf`), rejects executables, enforces 10 MB limit, and issues signed URLs for the private `request-attachments` bucket.

**Create Upload URL Request:**
```json
{
  "action": "create_upload_url",
  "request_id": "33333333-3333-4333-8333-333333333301",
  "filename": "kitchen-layout.pdf",
  "mime_type": "application/pdf",
  "file_size_bytes": 245760
}
```

**Create Download URL Request:**
```json
{
  "action": "create_download_url",
  "attachment_id": "<attachment-uuid>"
}
```

---

## 2. Database RPC Functions

### `public.admin_get_analytics_summary(p_start_date, p_end_date)`
Admin-only parameterized analytics summary.

**Example call:**
```ts
const { data, error } = await supabase.rpc("admin_get_analytics_summary", {
  p_start_date: "2026-01-01T00:00:00Z",
  p_end_date: "2026-12-31T23:59:59Z",
});
```

**Returns:**
```json
{
  "date_range": { "start": "2026-01-01T00:00:00Z", "end": "2026-12-31T23:59:59Z" },
  "total_requests": 8,
  "requests_created_in_range": 8,
  "completed_requests_in_range": 2,
  "avg_first_response_hours": 3.8,
  "avg_feedback_rating": 4.5,
  "requests_by_status": { "received": 1, "completed": 2 },
  "requests_by_type": { "new_installation": 4, "service_support": 2 },
  "requests_by_source": { "website": 4, "whatsapp": 1 },
  "requests_by_locality": [{ "locality": "Gachibowli", "count": 2 }],
  "recent_requests": [],
  "recent_feedback": []
}
```

### `public.admin_set_user_role(target_user_id, new_role)`
Admin-only role assignment (`'user'` or `'admin'`). Prevents self-demotion.

### `public.admin_add_request_note(p_request_id, p_note, p_is_internal)`
Admin-only helper to append internal (`is_internal = true`) or customer-visible notes to `request_activity`.

### `public.admin_export_customer_data(p_customer_id)`
Admin-only privacy export returning a customer's profile, requests, and feedback JSON bundle.

---

## 3. WhatsApp & Email Contact Integration (MVP)
- `public.public_business_settings` exposes `whatsapp_number` and `support_email`.
- Use `buildWhatsAppLink()` and `buildMailtoLink()` in [gas-pipeline-validation.ts](file:///Users/mac/Downloads/shravan%20projects/curio-motion-studio-main/src/lib/gas-pipeline-validation.ts) to open pre-filled `wa.me` or `mailto:` links.
- **Limitation:** `wa.me` and `mailto:` links are outbound-only; the application cannot read incoming customer WhatsApp or email replies without a future Meta WhatsApp Business Cloud API or inbound email webhook integration.
