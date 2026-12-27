import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, Flame, LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign In — FlameCare" },
      {
        name: "description",
        content:
          "Sign in with Google to access FlameCare residential gas-pipeline requests and management.",
      },
    ],
  }),
  component: LoginPage,
});

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function LoginPage() {
  const { isConfigured, isLoading, user, profile, signInWithGoogle, signOut } =
    useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleGoogleLogin = async () => {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Unable to start Google Sign-In."
      );
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage(null);
    await signOut();
  };

  const isAdminAccount =
    profile?.role === "admin" ||
    user?.email?.toLowerCase() === "flamecaresupport@gmail.com";

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#f5f5f7] text-[#1d1d1f] flex flex-col justify-between px-4 py-8 sm:px-6">
      <div
        className="pointer-events-none absolute left-1/2 top-1/4 h-96 w-96 -translate-x-1/2 rounded-full bg-zinc-300/40 blur-[130px]"
        aria-hidden="true"
      />

      <div className="relative mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/75 px-4 py-2 text-xs font-medium text-[#1d1d1f] backdrop-blur-xl shadow-sm hover:bg-white transition-colors"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Back to FlameCare
        </Link>
      </div>

      <main className="relative mx-auto w-full max-w-md my-12">
        <div className="rounded-3xl border border-white/90 bg-white/75 p-8 backdrop-blur-2xl shadow-[0_16px_48px_rgba(0,0,0,0.08)]">
          <div className="mb-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3 py-1 text-xs font-medium text-[#424245] mb-3">
              <Flame size={13} aria-hidden="true" />
              FlameCare Portal
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">
              {user ? "Your FlameCare Account" : "Sign in with Google"}
            </h1>
            <p className="mt-2 text-sm text-[#424245]">
              {user
                ? "You are signed in to FlameCare."
                : "Sign in with Google to submit pipeline requests or manage FlameCare."}
            </p>
          </div>

          {!isConfigured && (
            <div className="mb-6 rounded-xl border border-zinc-300 bg-white/80 p-4 text-sm text-[#1d1d1f]">
              <p className="font-medium">Supabase configuration required</p>
              <p className="mt-1 text-xs text-[#6e6e73]">
                Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to{" "}
                <code>.env.local</code>.
              </p>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-red-300 bg-red-50/90 p-3 text-sm text-red-700"
            >
              {errorMessage}
            </div>
          )}

          {isLoading ? (
            <div className="py-8 text-center text-sm text-[#6e6e73]">
              Checking session...
            </div>
          ) : user ? (
            <div className="space-y-6">
              <div className="flex items-center gap-3 rounded-2xl border border-zinc-200/80 bg-white/80 p-4 backdrop-blur-md">
                {profile?.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt={profile.full_name ?? "Account avatar"}
                    className="h-11 w-11 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1d1d1f] text-sm font-semibold text-white">
                    {(profile?.full_name ?? user.email ?? "F").slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[#1d1d1f]">
                    {profile?.full_name ??
                      (user.user_metadata?.["full_name"] as string | undefined) ??
                      "FlameCare User"}
                  </p>
                  <p className="truncate text-xs text-[#6e6e73]">
                    {profile?.email ?? user.email}
                  </p>
                </div>
                <span className="inline-flex items-center rounded-full border border-zinc-200 bg-white px-2.5 py-0.5 text-xs font-medium capitalize text-[#1d1d1f]">
                  {isAdminAccount ? "Admin" : "Client"}
                </span>
              </div>

              <div className="flex flex-col gap-3">
                {isAdminAccount && (
                  <Button
                    type="button"
                    className="w-full justify-between rounded-full bg-[#1d1d1f] text-white font-semibold hover:bg-[#333336]"
                    onClick={() => void navigate({ to: "/admin" })}
                  >
                    <span>Open Admin Dashboard</span>
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-between rounded-full border-zinc-300 bg-white/80 text-[#1d1d1f] hover:bg-white"
                  onClick={() => {
                    window.location.href = "/#request-pipeline";
                  }}
                >
                  <span>Request a Gas Pipeline</span>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  className="w-full rounded-full text-[#6e6e73] hover:bg-zinc-200/60 hover:text-[#1d1d1f]"
                  onClick={() => void handleSignOut()}
                >
                  <LogOut size={16} className="mr-2" aria-hidden="true" />
                  Sign out
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                disabled={!isConfigured || submitting}
                onClick={() => void handleGoogleLogin()}
                className="flex w-full items-center justify-center gap-3 rounded-full border border-zinc-200/90 bg-white/90 px-6 py-3.5 text-sm font-semibold text-[#1d1d1f] backdrop-blur-xl shadow-[0_8px_28px_rgba(0,0,0,0.08)] transition-all hover:bg-white disabled:opacity-60"
              >
                <GoogleIcon />
                {submitting ? "Redirecting to Google..." : "Continue with Google"}
              </button>
              <p className="text-center text-xs text-[#6e6e73]">
                Admins are directed to the Admin Dashboard; new users sign in as clients.
              </p>
            </div>
          )}
        </div>
      </main>

      <footer className="relative mx-auto w-full max-w-5xl text-center text-xs text-[#6e6e73]">
        FlameCare · Website built by <strong className="text-[#1d1d1f]">CodeWrap</strong>
      </footer>
    </div>
  );
}
