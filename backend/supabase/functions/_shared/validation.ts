export const EMAIL_REGEX = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

export const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "heic",
  "heif",
  "pdf",
]);

export const BLOCKED_EXECUTABLE_EXTENSIONS = new Set([
  "exe",
  "bat",
  "cmd",
  "sh",
  "js",
  "mjs",
  "cjs",
  "msi",
  "dll",
  "scr",
  "ps1",
  "vbs",
  "jar",
  "com",
  "pif",
  "php",
  "py",
  "rb",
  "pl",
]);

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export function sanitizeString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  if (!hasPlus && digits.length === 10 && /^[6-9]/.test(digits)) {
    return `+91${digits}`;
  }
  if (!hasPlus && digits.length === 12 && digits.startsWith("91")) {
    return `+${digits}`;
  }
  return hasPlus ? `+${digits}` : digits;
}

export function validateAttachmentMetadata(
  filename: string,
  mimeType: string,
  fileSizeBytes: number
): { valid: boolean; error?: string; extension?: string } {
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
    return { valid: false, error: "File size must be greater than 0 bytes" };
  }
  if (fileSizeBytes > MAX_ATTACHMENT_BYTES) {
    return { valid: false, error: "File size exceeds 10 MB limit" };
  }
  const cleanName = filename.trim();
  const ext = cleanName.includes(".")
    ? cleanName.split(".").pop()!.toLowerCase()
    : "";
  if (!ext || BLOCKED_EXECUTABLE_EXTENSIONS.has(ext)) {
    return { valid: false, error: "Executable or unknown file types are not permitted" };
  }
  if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(ext)) {
    return { valid: false, error: `Unsupported file extension: .${ext}` };
  }
  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType.toLowerCase())) {
    return { valid: false, error: `Unsupported MIME type: ${mimeType}` };
  }
  return { valid: true, extension: ext };
}

/**
 * Verifies Cloudflare Turnstile (or compatible CAPTCHA) token server-side.
 * If CAPTCHA_SECRET_KEY is not set in local dev, allows only when ALLOW_DEV_BYPASS=true.
 */
export async function verifyCaptchaToken(
  token: string | null,
  remoteIp?: string
): Promise<boolean> {
  const secret = Deno.env.get("CAPTCHA_SECRET_KEY");
  if (!secret) {
    return Deno.env.get("ALLOW_DEV_BYPASS") === "true";
  }
  if (!token) return false;

  const form = new URLSearchParams({
    secret,
    response: token,
    ...(remoteIp ? { remoteip: remoteIp } : {}),
  });

  const res = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      body: form,
    }
  );
  if (!res.ok) return false;
  const data = (await res.json()) as { success?: boolean };
  return data.success === true;
}
