export interface EmailPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Sends transactional email via Resend API using server-side secrets.
 * Retries up to 2 times on transient 5xx/network errors without throwing if non-blocking.
 */
export async function sendTransactionalEmail(
  payload: EmailPayload,
  options: { throwOnFailure?: boolean } = {}
): Promise<{ sent: boolean; id?: string; error?: string }> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const fromEmail =
    Deno.env.get("NOTIFICATION_FROM_EMAIL") ?? "notifications@deccansafeline.in";

  if (!apiKey) {
    const msg = "RESEND_API_KEY is not configured; skipping email delivery";
    console.warn(msg);
    if (options.throwOnFailure) throw new Error(msg);
    return { sent: false, error: msg };
  }

  const maxAttempts = 3;
  let lastError = "Unknown email error";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [payload.to],
          subject: payload.subject,
          text: payload.text,
          ...(payload.html ? { html: payload.html } : {}),
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        return { sent: true, id: data.id };
      }

      const errText = await res.text();
      lastError = `Resend API ${res.status}: ${errText}`;
      if (res.status < 500) break; // Do not retry 4xx
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, attempt * 300));
    }
  }

  console.error("Email delivery failed:", lastError);
  if (options.throwOnFailure) {
    throw new Error(lastError);
  }
  return { sent: false, error: lastError };
}
