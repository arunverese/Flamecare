import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export function getServiceClient(): SupabaseClient {
  const url = Deno.env.get("https://evnyycufchnxzdqidbph.supabase.co");
  const serviceKey = Deno.env.get("sb_publishable_9JqPXCxnF4zTrExSPRxtWA_mZS-1Y7K");
  if (!url || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getUserClient(authHeader: string): SupabaseClient {
  const url = Deno.env.get("https://evnyycufchnxzdqidbph.supabase.co");
  const anonKey = Deno.env.get("sb_publishable_9JqPXCxnF4zTrExSPRxtWA_mZS-1Y7K");
  if (!url || !anonKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY");
  }
  return createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface AuthContext {
  userId: string;
  email: string | null;
  role: "user" | "admin";
}

/**
 * Verifies the caller's JWT and looks up their authoritative role in public.profiles.
 * Never trusts client-supplied role flags.
 */
export async function requireAuthenticatedUser(
  req: Request,
  serviceClient: SupabaseClient
): Promise<AuthContext> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new HttpError(401, "Missing or invalid Authorization header");
  }

  const userClient = getUserClient(authHeader);
  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    throw new HttpError(401, "Unauthorized");
  }

  const { data: profile, error: profileError } = await serviceClient
    .from("profiles")
    .select("id, role, email")
    .eq("id", user.id)
    .single();

  if (profileError || !profile) {
    throw new HttpError(403, "User profile not found");
  }

  return {
    userId: profile.id,
    email: profile.email,
    role: profile.role === "admin" ? "admin" : "user",
  };
}

export async function requireAdmin(
  req: Request,
  serviceClient: SupabaseClient
): Promise<AuthContext> {
  const ctx = await requireAuthenticatedUser(req, serviceClient);
  if (ctx.role !== "admin") {
    throw new HttpError(403, "Forbidden: admin role required");
  }
  return ctx;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
