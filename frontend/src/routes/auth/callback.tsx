import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";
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
  const navigate = useNavigate();
  const { user, profile, isLoading, refreshProfile } = useAuth();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [exchanging, setExchanging] = useState(true);

  useEffect(() => {
    let active = true;

    const handleCallback = async () => {
      if (typeof window === "undefined") return;

      const params = new URLSearchParams(window.location.search);
      const oauthError = params.get("error_description") ?? params.get("error");
      if (oauthError) {
        if (active) {
          setErrorMessage(oauthError);
          setExchanging(false);
        }
        return;
      }

      if (!supabase) {
        if (active) {
          setErrorMessage("Supabase is not configured.");
          setExchanging(false);
        }
        return;
      }

      const code = params.get("code");
      if (code) {
        const exchangeError = await exchangeCodeOnce(code);
        if (exchangeError && active) {
          setErrorMessage(exchangeError);
          setExchanging(false);
          return;
        }
      }

      await refreshProfile();
      if (active) {
        setExchanging(false);
      }
    };

    void handleCallback();

    return () => {
      active = false;
    };
  }, [refreshProfile]);

  useEffect(() => {
    if (exchanging || isLoading || errorMessage) return;

    if (user) {
      const isAdminEmail =
        user.email?.toLowerCase() === "flamecaresupport@gmail.com";
      if (profile?.role === "admin" || isAdminEmail) {
        void navigate({ to: "/admin", replace: true });
      } else {
        const hasDraft =
          typeof window !== "undefined" &&
          Boolean(window.sessionStorage.getItem("flamecare_pending_request"));
        if (hasDraft) {
          window.location.replace("/#request-pipeline");
        } else {
          void navigate({ to: "/", replace: true });
        }
      }
    } else {
      void navigate({ to: "/login", replace: true });
    }
  }, [exchanging, isLoading, errorMessage, user, profile, navigate]);

  if (errorMessage) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-foreground">Sign-in could not be completed</h1>
          <p className="mt-2 text-sm text-destructive">{errorMessage}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Button asChild>
              <Link to="/login">Try again</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/">Go home</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="max-w-sm w-full rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <p className="text-sm font-medium text-foreground">Signing you in with Google...</p>
        <p className="mt-2 text-xs text-muted-foreground">
          Setting up your Nira profile and redirecting.
        </p>
      </div>
    </div>
  );
}
