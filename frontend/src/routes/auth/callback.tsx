import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({
    meta: [{ title: "Completing sign-in — FlameCare" }],
  }),
  component: AuthCallbackPage,
});

// Deduplicate PKCE code exchange across React StrictMode double-mounts.
const codeExchangePromises = new Map<string, Promise<string | null>>();

function exchangeCodeOnce(code: string): Promise<string | null> {
  const existing = codeExchangePromises.get(code);
  if (existing) return existing;

  const promise = (async () => {
    if (!supabase) return "Supabase is not configured.";
    const {
      data: { session: existingSession },
    } = await supabase.auth.getSession();
    if (existingSession) return null;

    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return error ? error.message : null;
  })();

  codeExchangePromises.set(code, promise);
  return promise;
}

function AuthCallbackPage() {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const handleCallback = async () => {
      if (typeof window === "undefined") return;

      const params = new URLSearchParams(window.location.search);
      const oauthError = params.get("error_description") ?? params.get("error");
      if (oauthError) {
        if (active) setErrorMessage(oauthError);
        return;
      }

      if (!supabase) {
        if (active) setErrorMessage("Supabase is not configured.");
        return;
      }

      const code = params.get("code");
      if (code) {
        const exchangeError = await exchangeCodeOnce(code);
        if (exchangeError) {
          if (active) setErrorMessage(exchangeError);
          return;
        }
      }

      // Check the persisted session directly so we never race against React context state.
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.replace("/login");
        return;
      }

      const isAdminEmail =
        session.user.email?.toLowerCase() === "flamecaresupport@gmail.com";

      if (isAdminEmail) {
        window.location.replace("/admin");
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", session.user.id)
        .maybeSingle();

      if (profile?.role === "admin") {
        window.location.replace("/admin");
        return;
      }

      const hasDraft = Boolean(
        window.sessionStorage.getItem("flamecare_pending_request")
      );
      window.location.replace(hasDraft ? "/#request-pipeline" : "/");
    };

    void handleCallback();

    return () => {
      active = false;
    };
  }, []);

  if (errorMessage) {
    return (
      <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-3xl border border-zinc-200 bg-white/80 p-8 text-center shadow-lg backdrop-blur-xl">
          <h1 className="text-xl font-semibold text-[#1d1d1f]">
            Sign-in could not be completed
          </h1>
          <p className="mt-2 text-sm text-red-600">{errorMessage}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Button asChild className="rounded-full bg-[#1d1d1f] text-white hover:bg-[#333336]">
              <Link to="/login">Try again</Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full">
              <Link to="/">Go home</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center px-4">
      <div className="max-w-sm w-full rounded-3xl border border-zinc-200 bg-white/80 p-8 text-center shadow-lg backdrop-blur-xl">
        <p className="text-sm font-semibold text-[#1d1d1f]">
          Signing you in with Google...
        </p>
        <p className="mt-2 text-xs text-[#6e6e73]">
          Setting up your FlameCare profile and redirecting.
        </p>
      </div>
    </div>
  );
}
