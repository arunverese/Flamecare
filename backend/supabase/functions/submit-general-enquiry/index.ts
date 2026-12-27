import { handleCors, jsonResponse } from "../_shared/cors.ts";
import { sendTransactionalEmail } from "../_shared/email.ts";
import { checkRateLimit, getClientIdentifier } from "../_shared/rate-limit.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import {
  EMAIL_REGEX,
  normalizePhone,
  sanitizeString,
  verifyCaptchaToken,
} from "../_shared/validation.ts";

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const serviceClient = getServiceClient();
    const clientId = getClientIdentifier(req);

    // Rate limit: max 5 enquiries per 15 minutes per IP/device
    const rl = await checkRateLimit(
      serviceClient,
      `enquiry:${clientId}`,
      5,
      15 * 60
    );
    if (!rl.allowed) {
      return jsonResponse(
        { error: "Too many requests. Please try again later." },
        429,
        { "Retry-After": String(rl.retryAfterSeconds) }
      );
    }

    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    // CAPTCHA / anti-spam verification
    const captchaToken = sanitizeString(body.captcha_token, 2048);
    const ipOnly = clientId.split(":")[0];
    const captchaOk = await verifyCaptchaToken(
      captchaToken,
      ipOnly === "unknown-ip" ? undefined : ipOnly
    );
    if (!captchaOk) {
      return jsonResponse({ error: "CAPTCHA verification failed" }, 400);
    }

    const fullName = sanitizeString(body.full_name, 120);
    const email = sanitizeString(body.email, 254)?.toLowerCase() ?? null;
    const phone = normalizePhone(body.phone);
    const message = sanitizeString(body.message, 2000);

    if (!fullName || fullName.length < 2) {
      return jsonResponse(
        { error: "full_name is required (2–120 characters)" },
        400
      );
    }
    if (!message || message.length < 5) {
      return jsonResponse(
        { error: "message is required (5–2000 characters)" },
        400
      );
    }
    if (!email && !phone) {
      return jsonResponse(
        { error: "At least one of email or phone is required" },
        400
      );
    }
    if (email && !EMAIL_REGEX.test(email)) {
      return jsonResponse({ error: "Invalid email format" }, 400);
    }

    const { error: insertError } = await serviceClient
      .from("general_enquiries")
      .insert({
        full_name: fullName,
        email,
        phone,
        message,
        status: "new",
      });

    if (insertError) {
      console.error("Failed to insert general enquiry:", insertError);
      return jsonResponse({ error: "Could not submit enquiry" }, 500);
    }

    // Notify support email configured in business_settings
    const { data: settings } = await serviceClient
      .from("business_settings")
      .select("support_email, business_name")
      .limit(1)
      .maybeSingle();

    if (settings?.support_email) {
      await sendTransactionalEmail({
        to: settings.support_email,
        subject: `[General Enquiry] New contact from ${fullName}`,
        text: [
          `New general enquiry received on ${settings.business_name ?? "Hyderabad Gas Pipeline"}:`,
          "",
          `Name: ${fullName}`,
          `Email: ${email ?? "N/A"}`,
          `Phone: ${phone ?? "N/A"}`,
          "",
          "Message:",
          message,
        ].join("\n"),
      });
    }

    // Return generic success response
    return jsonResponse({
      success: true,
      message: "Thank you. Your enquiry has been received.",
    });
  } catch (err) {
    console.error("submit-general-enquiry error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
