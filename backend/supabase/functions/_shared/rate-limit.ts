import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Persistent sliding-window rate limiter backed by public.rate_limits.
 */
export async function checkRateLimit(
  serviceClient: SupabaseClient,
  key: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const now = new Date();
  const windowStartCutoff = new Date(now.getTime() - windowSeconds * 1000);

  const { data: existing } = await serviceClient
    .from("rate_limits")
    .select("key, window_start, request_count")
    .eq("key", key)
    .maybeSingle();

  if (!existing || new Date(existing.window_start) < windowStartCutoff) {
    await serviceClient.from("rate_limits").upsert({
      key,
      window_start: now.toISOString(),
      request_count: 1,
    });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  if (existing.request_count >= limit) {
    const elapsedSec = Math.floor(
      (now.getTime() - new Date(existing.window_start).getTime()) / 1000
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, windowSeconds - elapsedSec),
    };
  }

  await serviceClient
    .from("rate_limits")
    .update({ request_count: existing.request_count + 1 })
    .eq("key", key);

  return {
    allowed: true,
    remaining: Math.max(0, limit - (existing.request_count + 1)),
    retryAfterSeconds: 0,
  };
}

export function getClientIdentifier(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0].trim() : "unknown-ip";
  const deviceId = req.headers.get("x-device-id")?.trim() ?? "";
  return deviceId ? `${ip}:${deviceId.slice(0, 64)}` : ip;
}
