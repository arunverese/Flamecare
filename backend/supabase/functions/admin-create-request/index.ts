import { handleCors, jsonResponse } from "../_shared/cors.ts";
import { sendTransactionalEmail } from "../_shared/email.ts";
import {
  getServiceClient,
  HttpError,
  requireAdmin,
} from "../_shared/supabase.ts";
import {
  EMAIL_REGEX,
  normalizePhone,
  sanitizeString,
} from "../_shared/validation.ts";

const VALID_SOURCES = new Set(["whatsapp", "phone", "referral", "manual", "website"]);
const VALID_REQUEST_TYPES = new Set([
  "new_installation",
  "site_assessment",
  "service_support",
  "other",
]);
const VALID_PROPERTY_TYPES = new Set([
  "independent_home",
  "villa",
  "apartment_flat",
  "apartment_project",
  "other",
]);
const VALID_CONTACT_METHODS = new Set(["whatsapp", "phone", "email"]);

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const serviceClient = getServiceClient();
    const admin = await requireAdmin(req, serviceClient);

    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const source = sanitizeString(body.source, 32) ?? "manual";
    const requestType = sanitizeString(body.request_type, 32);
    const propertyType = sanitizeString(body.property_type, 32);
    const propertyName = sanitizeString(body.property_name, 160);
    const address = sanitizeString(body.address, 500);
    const locality = sanitizeString(body.locality, 120);
    const city = sanitizeString(body.city, 80) ?? "Hyderabad";
    const message = sanitizeString(body.message, 2000);
    const preferredContactMethod = sanitizeString(
      body.preferred_contact_method,
      20
    );
    const preferredContactTime = sanitizeString(
      body.preferred_contact_time,
      80
    );
    const contactConsent = body.contact_consent === true;
    const notifyCustomer = body.notify_customer === true;

    if (!VALID_SOURCES.has(source)) {
      return jsonResponse({ error: "Invalid source" }, 400);
    }
    if (!requestType || !VALID_REQUEST_TYPES.has(requestType)) {
      return jsonResponse({ error: "Invalid request_type" }, 400);
    }
    if (!propertyType || !VALID_PROPERTY_TYPES.has(propertyType)) {
      return jsonResponse({ error: "Invalid property_type" }, 400);
    }
    if (!address || address.length < 5) {
      return jsonResponse({ error: "address is required (5–500 chars)" }, 400);
    }
    if (!locality || locality.length < 2) {
      return jsonResponse({ error: "locality is required (2–120 chars)" }, 400);
    }
    if (!contactConsent) {
      return jsonResponse(
        { error: "Explicit customer contact_consent is required" },
        400
      );
    }
    if (
      preferredContactMethod &&
      !VALID_CONTACT_METHODS.has(preferredContactMethod)
    ) {
      return jsonResponse({ error: "Invalid preferred_contact_method" }, 400);
    }

    // Resolve or create customer profile
    let customerId = sanitizeString(body.customer_id, 64);
    let customerEmail: string | null = null;
    let customerName: string | null = null;

    if (customerId) {
      const { data: existingProfile, error: profErr } = await serviceClient
        .from("profiles")
        .select("id, email, full_name")
        .eq("id", customerId)
        .single();
      if (profErr || !existingProfile) {
        return jsonResponse({ error: "Specified customer_id not found" }, 404);
      }
      customerEmail = existingProfile.email;
      customerName = existingProfile.full_name;
    } else {
      const customerInput = (body.customer ?? {}) as Record<string, unknown>;
      const fullName = sanitizeString(customerInput.full_name, 120);
      const email =
        sanitizeString(customerInput.email, 254)?.toLowerCase() ?? null;
      const phone = normalizePhone(customerInput.phone);
      const custPrefMethod = sanitizeString(
        customerInput.preferred_contact_method,
        20
      );

      if (!fullName) {
        return jsonResponse(
          { error: "Either customer_id or customer.full_name is required" },
          400
        );
      }
      if (!email && !phone) {
        return jsonResponse(
          { error: "customer.email or customer.phone is required" },
          400
        );
      }
      if (email && !EMAIL_REGEX.test(email)) {
        return jsonResponse({ error: "Invalid customer.email format" }, 400);
      }

      // Check existing profile by email first
      if (email) {
        const { data: foundByEmail } = await serviceClient
          .from("profiles")
          .select("id, email, full_name")
          .eq("email", email)
          .maybeSingle();
        if (foundByEmail) {
          customerId = foundByEmail.id;
          customerEmail = foundByEmail.email;
          customerName = foundByEmail.full_name;
        }
      }

      if (!customerId) {
        const { data: createdAuth, error: createAuthErr } =
          await serviceClient.auth.admin.createUser({
            ...(email ? { email, email_confirm: true } : {}),
            ...(phone && !email ? { phone, phone_confirm: true } : {}),
            user_metadata: { full_name: fullName },
          });

        if (createAuthErr || !createdAuth.user) {
          console.error("Failed to create customer auth user:", createAuthErr);
          return jsonResponse(
            { error: "Failed to provision customer profile" },
            500
          );
        }

        customerId = createdAuth.user.id;
        customerEmail = email;
        customerName = fullName;

        // Update optional phone & preferred_contact_method on the trigger-created profile
        await serviceClient
          .from("profiles")
          .update({
            full_name: fullName,
            ...(phone ? { phone } : {}),
            ...(custPrefMethod && VALID_CONTACT_METHODS.has(custPrefMethod)
              ? { preferred_contact_method: custPrefMethod }
              : {}),
          })
          .eq("id", customerId);
      }
    }

    // Insert installation request (trigger generates reference_number + request_created activity)
    const { data: insertedReq, error: insertErr } = await serviceClient
      .from("installation_requests")
      .insert({
        customer_id: customerId,
        source,
        request_type: requestType,
        property_type: propertyType,
        property_name: propertyName,
        address,
        locality,
        city,
        message,
        preferred_contact_method: preferredContactMethod,
        preferred_contact_time: preferredContactTime,
        contact_consent: true,
        status: "received",
      })
      .select("*")
      .single();

    if (insertErr || !insertedReq) {
      console.error("Failed to create installation request:", insertErr);
      return jsonResponse(
        { error: "Failed to create installation request" },
        500
      );
    }

    // Record admin intake activity note
    await serviceClient.from("request_activity").insert({
      request_id: insertedReq.id,
      actor_id: admin.userId,
      event_type: "admin_note_added",
      note: `Manual intake created by admin via ${source}`,
      is_internal: true,
    });

    // Optional customer notification if explicit consent & email channel available
    let customerNotified = false;
    if (notifyCustomer && contactConsent && customerEmail) {
      const emailRes = await sendTransactionalEmail({
        to: customerEmail,
        subject: `Request Received: ${insertedReq.reference_number}`,
        text: [
          `Hello ${customerName ?? "Customer"},`,
          "",
          `Your residential gas-pipeline request (${insertedReq.reference_number}) has been logged for ${insertedReq.locality}, ${insertedReq.city}.`,
          `Request Type: ${insertedReq.request_type}`,
          `Current Status: ${insertedReq.status}`,
          "",
          `Our Hyderabad operations team will reach out shortly.`,
        ].join("\n"),
      });
      customerNotified = emailRes.sent;
    }

    return jsonResponse(
      {
        request: insertedReq,
        customer_notified: customerNotified,
      },
      201
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error("admin-create-request error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
