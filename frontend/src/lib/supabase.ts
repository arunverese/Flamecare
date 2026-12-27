import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
const supabaseAnonKey = import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        flowType: "pkce",
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

/**
 * Initiates Google OAuth sign-in via Supabase Auth.
 * New users automatically receive a `profiles` row with `role = 'user'`
 * via the database `handle_new_user()` trigger.
 */
export async function signInWithGoogle(redirectTo?: string) {
  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local."
    );
  }

  const callbackUrl =
    redirectTo ??
    (typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      ...(callbackUrl ? { redirectTo: callbackUrl } : {}),
      queryParams: {
        access_type: "offline",
        prompt: "select_account",
      },
    },
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function signOutUser() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}
