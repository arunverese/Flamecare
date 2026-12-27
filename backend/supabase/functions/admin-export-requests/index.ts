import { corsHeaders, handleCors, jsonResponse } from "../_shared/cors.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import {
  getServiceClient,
  HttpError,
  requireAdmin,
} from "../_shared/supabase.ts";
import { sanitizeString } from "../_shared/validation.ts";

function csvEscape(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const serviceClient = getServiceClient();
    const admin = await requireAdmin(req, serviceClient);

    // Rate limit exports: max 10 per 10 minutes per admin
    const rl = await checkRateLimit(
      serviceClient,
      `export:${admin.userId}`,
      10,
      10 * 60
    );
    if (!rl.allowed) {
      return jsonResponse(
        { error: "Export rate limit exceeded. Try again shortly." },
        429,
        { "Retry-After": String(rl.retryAfterSeconds) }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const status = sanitizeString(body.status, 32);
    const requestType = sanitizeString(body.request_type, 32);
    const source = sanitizeString(body.source, 32);
    const locality = sanitizeString(body.locality, 120);
    const startDate = sanitizeString(body.start_date, 40);
    const endDate = sanitizeString(body.end_date, 40);

    let query = serviceClient
      .from("installation_requests")
      .select(
        "reference_number, status, request_type, property_type, property_name, locality, city, source, preferred_contact_method, submitted_at, contacted_at, last_status_changed_at, archived_at"
      )
      .order("submitted_at", { ascending: false })
      .limit(5000);

    if (status) query = query.eq("status", status);
    if (requestType) query = query.eq("request_type", requestType);
    if (source) query = query.eq("source", source);
    if (locality) query = query.ilike("locality", `%${locality}%`);
    if (startDate) query = query.gte("submitted_at", startDate);
    if (endDate) query = query.lte("submitted_at", endDate);

    const { data: rows, error } = await query;
    if (error) {
      console.error("Export query failed:", error);
      return jsonResponse({ error: "Failed to export requests" }, 500);
    }

    const safeRows = rows ?? [];

    // Log export for auditability
    await serviceClient.from("export_audit_logs").insert({
      admin_id: admin.userId,
      filters: { status, requestType, source, locality, startDate, endDate },
      row_count: safeRows.length,
    });

    const headers = [
      "reference_number",
      "status",
      "request_type",
      "property_type",
      "property_name",
      "locality",
      "city",
      "source",
      "preferred_contact_method",
      "submitted_at",
      "contacted_at",
      "last_status_changed_at",
      "archived_at",
    ];

    const lines = [
      headers.join(","),
      ...safeRows.map((row) =>
        headers.map((h) => csvEscape((row as Record<string, unknown>)[h])).join(",")
      ),
    ];

    return new Response(lines.join("\n"), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="installation-requests-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error("admin-export-requests error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
