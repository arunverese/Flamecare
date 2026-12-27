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
      feedback_id?: string;
      record?: { id?: string };
    } | null;

    const feedbackId = body?.feedback_id ?? body?.record?.id;
    if (!feedbackId) {
      return jsonResponse({ error: "feedback_id is required" }, 400);
    }

    const { data: fb, error: fbErr } = await serviceClient
      .from("feedback")
      .select("id, request_id, customer_id, rating, testimonial_consent, created_at")
      .eq("id", feedbackId)
      .single();

    if (fbErr || !fb) {
      return jsonResponse({ error: "Feedback not found" }, 404);
    }

    if (!isWebhook && !isAdminCaller && fb.customer_id !== callerId) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    const [{ data: reqRow }, { data: settings }] = await Promise.all([
      serviceClient
        .from("installation_requests")
        .select("reference_number")
        .eq("id", fb.request_id)
        .single(),
      serviceClient
        .from("business_settings")
        .select("support_email")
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

    const adminDashboardUrl =
      Deno.env.get("ADMIN_DASHBOARD_URL") ??
      "https://your-production-domain.com/admin/feedback";

    const emailRes = await sendTransactionalEmail({
      to: supportEmail,
      subject: `[Feedback ${fb.rating}/5] Request ${reqRow?.reference_number ?? fb.request_id}`,
      text: [
        `New customer feedback submitted:`,
        "",
        `Request Reference: ${reqRow?.reference_number ?? fb.request_id}`,
        `Rating: ${fb.rating} / 5`,
        `Testimonial Consent: ${fb.testimonial_consent ? "Yes" : "No"}`,
        `Submitted At: ${fb.created_at}`,
        "",
        `Review in Admin Dashboard: ${adminDashboardUrl}`,
      ].join("\n"),
    });

    return jsonResponse({ notified: emailRes.sent });
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error("notify-feedback-received error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
