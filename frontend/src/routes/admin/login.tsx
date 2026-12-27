import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, Lock, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/admin/login")({
  head: () => ({
    meta: [
      { title: "Admin Sign In — FlameCare" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminLoginPage,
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

function AdminLoginPage() {
  const { isConfigured, isLoading, user, profile, isAdmin, signInWithGoogle, signOut } =
    useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleAdminGoogleLogin = async () => {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem("flamecare_login_intent", "admin");
      }
      await signInWithGoogle();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Unable to start Admin Google Sign-In."
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col justify-between px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to FlameCare
        </Link>
        <Link
          to="/login"
          className="text-xs font-medium text-zinc-400 hover:text-white transition-colors"
        >
          Customer Login →
        </Link>
      </div>

      <main className="mx-auto w-full max-w-md my-12">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8 shadow-xl">
          <div className="mb-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-400 mb-3">
              <Lock size={12} aria-hidden="true" />
              FlameCare Admin Portal
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Administrator Sign In
            </h1>
            <p className="mt-2 text-sm text-zinc-400">
              Restricted to authorized FlameCare administrators to review, approve, and
              manage pipeline requests and users.
            </p>
          </div>

          {!isConfigured && (
            <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              <p className="font-medium">Supabase configuration required</p>
              <p className="mt-1 text-xs opacity-90">
                Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to{" "}
                <code>.env.local</code>.
              </p>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
            >
              {errorMessage}
            </div>
          )}

          {isLoading ? (
            <div className="py-8 text-center text-sm text-zinc-400">
              Verifying administrator session...
            </div>
          ) : user ? (
            <div className="space-y-6">
              <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/20 text-sm font-semibold text-amber-400">
                  {(profile?.full_name ?? user.email ?? "A").slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">
                    {profile?.full_name ?? user.email}
                  </p>
                  <p className="truncate text-xs text-zinc-400">
                    {profile?.email ?? user.email}
                  </p>
                </div>
                <span className="inline-flex items-center rounded-full border border-zinc-700 px-2.5 py-0.5 text-xs font-medium capitalize text-zinc-200">
                  {profile?.role ?? "user"}
                </span>
              </div>

              {isAdmin ? (
                <Button
                  type="button"
                  className="w-full justify-between bg-amber-500 text-zinc-950 hover:bg-amber-400"
                  onClick={() => void navigate({ to: "/admin" })}
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    <ShieldCheck size={16} aria-hidden="true" />
                    Enter Admin Dashboard
                  </span>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Button>
              ) : (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200 space-y-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <ShieldAlert size={15} />
                    Not an Admin Account
                  </div>
                  <p>
                    Signed in as <strong>{user.email}</strong>. Please sign out and sign in
                    with your admin account (<code>flamecaresupport@gmail.com</code>).
                  </p>
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                className="w-full border-zinc-700 bg-transparent text-zinc-200 hover:bg-zinc-800"
                onClick={() => void signOut()}
              >
                <LogOut size={16} className="mr-2" aria-hidden="true" />
                Sign out
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <Button
                type="button"
                size="lg"
                className="w-full gap-3 bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400"
                disabled={!isConfigured || submitting}
                onClick={() => void handleAdminGoogleLogin()}
              >
                <GoogleIcon />
                {submitting ? "Redirecting to Google..." : "Sign in as Admin with Google"}
              </Button>
              <p className="text-center text-xs text-zinc-500">
                Use your authorized FlameCare administrator Google account (e.g.{" "}
                <code>flamecaresupport@gmail.com</code>).
              </p>
            </div>
          )}
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-xs text-zinc-500">
        FlameCare Operations &amp; Admin Portal
      </footer>
    </div>
  );
}
