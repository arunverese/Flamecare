import { z } from "zod";

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
] as const;

export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024;

export const installationRequestSchema = z.object({
  request_type: z.enum([
    "new_installation",
    "site_assessment",
    "service_support",
    "other",
  ]),
  property_type: z.enum([
    "independent_home",
    "villa",
    "apartment_flat",
    "apartment_project",
    "other",
  ]),
  property_name: z.string().trim().max(160).optional().nullable(),
  address: z.string().trim().min(5).max(500),
  locality: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80).default("Hyderabad"),
  message: z.string().trim().max(2000).optional().nullable(),
  preferred_contact_method: z.enum(["whatsapp", "phone", "email"]).optional().nullable(),
  preferred_contact_time: z.string().trim().max(80).optional().nullable(),
  contact_consent: z.literal(true, {
    error: "Explicit contact consent is required",
  }),
});

export const generalEnquirySchema = z
  .object({
    full_name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254).optional().nullable(),
    phone: z.string().trim().min(7).max(20).optional().nullable(),
    message: z.string().trim().min(5).max(2000),
    captcha_token: z.string().min(1, "CAPTCHA token is required"),
  })
  .refine((val) => Boolean(val.email || val.phone), {
    message: "Either email or phone is required",
  });

export const feedbackSchema = z.object({
  request_id: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional().nullable(),
  testimonial_consent: z.boolean().default(false),
});

export function buildWhatsAppLink(
  whatsappNumber: string,
  options: { referenceNumber?: string; locality?: string; message?: string } = {}
): string {
  const digits = whatsappNumber.replace(/\D/g, "");
  const parts = ["Hello, I have a residential gas-pipeline enquiry in Hyderabad."];
  if (options.referenceNumber) {
    parts.push(`Reference: ${options.referenceNumber}`);
  }
  if (options.locality) {
    parts.push(`Locality: ${options.locality}`);
  }
  if (options.message) {
    parts.push(options.message);
  }
  const text = encodeURIComponent(parts.join(" "));
  return `https://wa.me/${digits}?text=${text}`;
}

export function buildMailtoLink(
  supportEmail: string,
  options: { referenceNumber?: string; subject?: string; body?: string } = {}
): string {
  const subject =
    options.subject ??
    (options.referenceNumber
      ? `Gas Pipeline Request ${options.referenceNumber}`
      : "Gas Pipeline Enquiry - Hyderabad");
  const body =
    options.body ??
    (options.referenceNumber
      ? `Hello,\n\nRegarding my request ${options.referenceNumber}:\n`
      : "Hello,\n\nI would like to enquire about residential gas-pipeline services in Hyderabad.\n");
  return `mailto:${encodeURIComponent(supportEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
}
