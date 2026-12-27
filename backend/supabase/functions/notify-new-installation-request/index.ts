import { handleCors, jsonResponse } from "../_shared/cors.ts";
import { sendTransactionalEmail } from "../_shared/email.ts";
import {
  getServiceClient,
  HttpError,
  requireAuthenticatedUser,
} from "../_shared/supabase.ts";

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const serviceClient = getServiceClient();

    // Allow either a signed Database Webhook secret OR the authenticated request owner/admin
    const webhookSecret = Deno.env.get("INTERNAL_WEBHOOK_SECRET");
    const providedSecret = req.headers.get("x-webhook-secret");
    const isWebhook = Boolean(webhookSecret && providedSecret === webhookSecret);

    let callerId: string | null = null;
    let isAdminCaller = false;
    if (!isWebhook) {
      const auth = await requireAuthenticatedUser(req, serviceClient);
      callerId = auth.userId;
      isAdminCaller = auth.role === "admin";
    }

    const body = (await req.json().catch(() => null)) as {
      request_id?: string;
      record?: { id?: string };
    } | null;

    const requestId = body?.request_id ?? body?.record?.id;
    if (!requestId) {
      return jsonResponse({ error: "request_id is required" }, 400);
    }

    const { data: reqRow, error: reqErr } = await serviceClient
      .from("installation_requests")
      .select(
        "id, reference_number, customer_id, request_type, property_type, locality, preferred_contact_method, submitted_at"
      )
      .eq("id", requestId)
      .single();

    if (reqErr || !reqRow) {
      return jsonResponse({ error: "Installation request not found" }, 404);
    }

    if (!isWebhook && !isAdminCaller && reqRow.customer_id !== callerId) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    const [{ data: customer }, { data: settings }] = await Promise.all([
      serviceClient
        .from("profiles")
        .select("full_name")
        .eq("id", reqRow.customer_id)
        .single(),
      serviceClient
        .from("business_settings")
        .select("support_email, business_name")
        .limit(1)
        .maybeSingle(),
    ]);

    const supportEmail =
      settings?.support_email ?? Deno.env.get("ADMIN_FALLBACK_EMAIL");
    if (!supportEmail) {
      return jsonResponse({
        notified: false,
        reason: "No support_email configured",
      });
    }

    const emailRes = await sendTransactionalEmail({
      to: supportEmail,
      subject: `[New Request ${reqRow.reference_number}] ${reqRow.request_type} in ${reqRow.locality}`,
      text: [
        `New installation/service request received:`,
        "",
        `Reference: ${reqRow.reference_number}`,
        `Customer: ${customer?.full_name ?? "Customer"}`,
        `Locality: ${reqRow.locality}`,
        `Request Type: ${reqRow.request_type}`,
        `Property Type: ${reqRow.property_type}`,
        `Preferred Contact: ${reqRow.preferred_contact_method ?? "not specified"}`,
        `Submitted At: ${reqRow.submitted_at}`,
      ].join("\n"),
    });

    return jsonResponse({
      notified: emailRes.sent,
      reference_number: reqRow.reference_number,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error("notify-new-installation-request error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
