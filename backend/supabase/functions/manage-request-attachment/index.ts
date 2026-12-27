import { handleCors, jsonResponse } from "../_shared/cors.ts";
import {
  getServiceClient,
  HttpError,
  requireAuthenticatedUser,
} from "../_shared/supabase.ts";
import {
  sanitizeString,
  validateAttachmentMetadata,
} from "../_shared/validation.ts";

const BUCKET = "request-attachments";

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuthenticatedUser(req, serviceClient);

    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const action = sanitizeString(body.action, 32);

    if (action === "create_upload_url") {
      const requestId = sanitizeString(body.request_id, 64);
      const filename = sanitizeString(body.filename, 255);
      const mimeType = sanitizeString(body.mime_type, 100);
      const fileSizeBytes = Number(body.file_size_bytes);

      if (!requestId || !filename || !mimeType) {
        return jsonResponse(
          { error: "request_id, filename, and mime_type are required" },
          400
        );
      }

      const validation = validateAttachmentMetadata(
        filename,
        mimeType,
        fileSizeBytes
      );
      if (!validation.valid) {
        return jsonResponse({ error: validation.error }, 400);
      }

      const { data: reqRow } = await serviceClient
        .from("installation_requests")
        .select("id, customer_id")
        .eq("id", requestId)
        .single();

      if (!reqRow) {
        return jsonResponse({ error: "Installation request not found" }, 404);
      }

      if (auth.role !== "admin" && reqRow.customer_id !== auth.userId) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }

      const safeFilename = filename.replace(/[^A-Za-z0-9._-]/g, "_");
      const storagePath = `${requestId}/${crypto.randomUUID()}-${safeFilename}`;

      const { data: signed, error: signErr } = await serviceClient.storage
        .from(BUCKET)
        .createSignedUploadUrl(storagePath);

      if (signErr || !signed) {
        console.error("Failed to create signed upload URL:", signErr);
        return jsonResponse(
          { error: "Could not generate upload URL" },
          500
        );
      }

      // Record attachment metadata
      const { data: attachment, error: dbErr } = await serviceClient
        .from("request_attachments")
        .insert({
          request_id: requestId,
          uploaded_by: auth.userId,
          storage_path: storagePath,
          original_filename: filename,
          mime_type: mimeType.toLowerCase(),
          file_size_bytes: fileSizeBytes,
        })
        .select("*")
        .single();

      if (dbErr) {
        console.error("Failed to record attachment metadata:", dbErr);
        return jsonResponse(
          { error: "Could not record attachment metadata" },
          500
        );
      }

      return jsonResponse({
        upload_url: signed.signedUrl,
        token: signed.token,
        path: storagePath,
        attachment,
      });
    }

    if (action === "create_download_url") {
      const attachmentId = sanitizeString(body.attachment_id, 64);
      if (!attachmentId) {
        return jsonResponse({ error: "attachment_id is required" }, 400);
      }

      const { data: att } = await serviceClient
        .from("request_attachments")
        .select("id, request_id, storage_path, installation_requests(customer_id)")
        .eq("id", attachmentId)
        .single();

      if (!att) {
        return jsonResponse({ error: "Attachment not found" }, 404);
      }

      const ownerId = (
        att.installation_requests as unknown as { customer_id?: string } | null
      )?.customer_id;
      if (auth.role !== "admin" && ownerId !== auth.userId) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }

      const { data: signed, error: signErr } = await serviceClient.storage
        .from(BUCKET)
        .createSignedUrl(att.storage_path, 300); // 5 minutes

      if (signErr || !signed) {
        console.error("Failed to create signed download URL:", signErr);
        return jsonResponse(
          { error: "Could not generate download URL" },
          500
        );
      }

      return jsonResponse({
        signed_url: signed.signedUrl,
        expires_in_seconds: 300,
      });
    }

    return jsonResponse({ error: "Unsupported action" }, 400);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error("manage-request-attachment error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
