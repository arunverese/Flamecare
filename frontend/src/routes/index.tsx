import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Flame,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  User,
  X,
  XCircle,
} from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/lib/supabase";
import { buildWhatsAppLink } from "@/lib/gas-pipeline-validation";
import type { PropertyType, RequestStatus, RequestType } from "@/types/database.types";

const businessName = "FlameCare";
const ownerName = "Arun Yadav";
const ownerMobile = "8328459468";
const DEFAULT_WHATSAPP_NUMBER = "918328459468";
const rawWhatsappDigits = (
  import.meta.env["VITE_WHATSAPP_NUMBER"] || DEFAULT_WHATSAPP_NUMBER
).replace(/\D/g, "");
const whatsappNumber =
  rawWhatsappDigits.length === 10 ? `91${rawWhatsappDigits}` : rawWhatsappDigits;
const supportEmail =
  (import.meta.env["VITE_SUPPORT_EMAIL"] as string | undefined) ||
  "flamecaresupport@gmail.com";
const whatsappHref = whatsappNumber
  ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
      "Hi FlameCare, I would like to request a residential gas-pipeline installation."
    )}`
  : undefined;
const emailHref = supportEmail
  ? `mailto:${supportEmail}?subject=${encodeURIComponent(
      "FlameCare Residential Gas-Pipeline Enquiry"
    )}`
  : undefined;

const PENDING_REQUEST_KEY = "flamecare_pending_request";

interface PipelineFormDraft {
  name: string;
  phone: string;
  area: string;
  address: string;
  propertyType: PropertyType;
  requestType: RequestType;
  notes: string;
  consent: boolean;
}

const DEFAULT_DRAFT: PipelineFormDraft = {
  name: "",
  phone: "",
  area: "",
  address: "",
  propertyType: "independent_home",
  requestType: "new_installation",
  notes: "",
  consent: true,
};

const services = [
  {
    number: "01",
    title: "New Home Installations",
    description:
      "End-to-end copper & GI pipeline routing from utility area to kitchen stove with neat wall clamping.",
    detail: "Independent homes",
  },
  {
    number: "02",
    title: "Villas & Communities",
    description:
      "Multi-point manifold systems and pressure-balanced networks engineered for villas and apartments.",
    detail: "Villas & gated projects",
  },
  {
    number: "03",
    title: "Safety & Pressure Audits",
    description:
      "Nitrogen leak testing, regulator upgrades, and rapid diagnostics for existing residential gas lines.",
    detail: "Inspection & service",
  },
];

const steps = [
  {
    number: "01",
    title: "Send your area & address",
    description:
      "Fill in the quick pipeline request form below or reach us directly on WhatsApp.",
  },
  {
    number: "02",
    title: "On-site safety survey",
    description:
      "Our team approves your request, inspects routing paths, and confirms material specs.",
  },
  {
    number: "03",
    title: "Certified installation & test",
    description:
      "Clean installation followed by full pressure & leak testing before your first flame.",
  },
];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: `${businessName} — Safe Residential Gas Pipelines Across Hyderabad` },
      {
        name: "description",
        content:
          "FlameCare delivers safe, pressure-tested residential gas-pipeline installation and service across Hyderabad.",
      },
      {
        property: "og:title",
        content: `${businessName} — Safe Residential Gas Pipelines`,
      },
      {
        property: "og:description",
        content:
          "FlameCare residential gas-pipeline installation, safety inspection and support across Hyderabad.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string"
  ) {
    return (err as { message: string }).message;
  }
  return fallback;
}

function formatClientStatus(status: RequestStatus) {
  switch (status) {
    case "site_visit_scheduled":
    case "in_progress":
    case "completed":
      return { label: "Approved", tone: "approved" as const };
    case "closed":
      return { label: "Unapproved / Closed", tone: "closed" as const };
    default:
      return { label: "Pending Admin Review", tone: "pending" as const };
  }
}

function Index() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, profile, isAdmin, signInWithGoogle, refreshProfile } = useAuth();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<PipelineFormDraft>(DEFAULT_DRAFT);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const myRequestsQuery = useQuery({
    queryKey: ["client", "my-requests", user?.id],
    enabled: Boolean(supabase && user?.id),
    queryFn: async () => {
      if (!supabase || !user?.id) return [];
      const { data, error } = await supabase
        .from("installation_requests")
        .select("id, reference_number, locality, address, status, submitted_at")
        .eq("customer_id", user.id)
        .is("archived_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.sessionStorage.getItem(PENDING_REQUEST_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<PipelineFormDraft>;
          setForm((prev) => ({ ...prev, ...parsed }));
        } catch {
          // ignore malformed storage
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!profile && !user) return;
    setForm((prev) => ({
      ...prev,
      name:
        prev.name ||
        profile?.full_name ||
        (user?.user_metadata?.["full_name"] as string | undefined) ||
        "",
      phone: prev.phone || profile?.phone || "",
    }));
  }, [profile, user]);

  const closeMenu = () => setMenuOpen(false);
  const isUserAdmin =
    isAdmin || user?.email?.toLowerCase() === "flamecaresupport@gmail.com";

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmittedRef(null);

    if (!form.name.trim() || !form.area.trim() || !form.address.trim()) {
      setSubmitError("Please enter your name, area, and full address.");
      return;
    }
    if (!form.consent) {
      setSubmitError("Please confirm contact consent so our team can reach you.");
      return;
    }

    if (!user) {
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(PENDING_REQUEST_KEY, JSON.stringify(form));
      }
      try {
        await signInWithGoogle();
      } catch (err) {
        setSubmitError(
          extractErrorMessage(
            err,
            "Please sign in with Google to submit your request."
          )
        );
      }
      return;
    }

    if (!supabase) {
      setSubmitError("Supabase is not configured.");
      return;
    }

    setSubmitting(true);
    try {
      if (!profile) {
        const { error: upsertErr } = await supabase.from("profiles").upsert(
          {
            id: user.id,
            email: user.email ?? null,
            full_name: form.name.trim(),
            ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
          },
          { onConflict: "id" }
        );
        if (upsertErr) throw upsertErr;
        await refreshProfile();
      } else {
        const { error: updateErr } = await supabase
          .from("profiles")
          .update({
            full_name: form.name.trim(),
            ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
          })
          .eq("id", user.id);
        if (updateErr) throw updateErr;
      }

      const messageParts = [
        `Name: ${form.name.trim()}`,
        form.phone.trim() ? `Phone: ${form.phone.trim()}` : null,
        form.notes.trim() ? `Notes: ${form.notes.trim()}` : null,
      ].filter(Boolean);

      const { data, error } = await supabase
        .from("installation_requests")
        .insert({
          customer_id: user.id,
          source: "website",
          status: "received",
          request_type: form.requestType,
          property_type: form.propertyType,
          address: form.address.trim(),
          locality: form.area.trim(),
          city: "Hyderabad",
          message: messageParts.join(" | "),
          preferred_contact_method: form.phone.trim() ? "whatsapp" : "email",
          contact_consent: true,
        })
        .select("reference_number")
        .single();

      if (error) throw error;

      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(PENDING_REQUEST_KEY);
      }
      setSubmittedRef(data?.reference_number ?? "Submitted");
      setForm((prev) => ({ ...DEFAULT_DRAFT, name: prev.name, phone: prev.phone }));
      void queryClient.invalidateQueries({ queryKey: ["client", "my-requests"] });
    } catch (err) {
      setSubmitError(
        extractErrorMessage(
          err,
          "Unable to submit your pipeline request. Please try again."
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] selection:bg-zinc-900 selection:text-white"
      id="top"
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      {/* Apple-Style Light Frosted Glassmorphism Top Navigation */}
      <header className="sticky top-0 z-50 px-4 pt-3 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between rounded-2xl border border-white/80 bg-white/75 px-4 py-2.5 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.06)] sm:px-6">
          <a
            className="flex items-center gap-2.5 font-semibold tracking-tight text-[#1d1d1f]"
            href="#top"
            onClick={closeMenu}
            aria-label={`${businessName} home`}
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#1d1d1f] text-white shadow-sm">
              <Flame size={17} aria-hidden="true" />
            </span>
            <span className="text-base font-bold tracking-tight">{businessName}</span>
            <span className="hidden text-xs text-[#6e6e73] sm:inline">| Home</span>
          </a>

          <button
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white/80 text-[#1d1d1f] md:hidden"
            type="button"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
            aria-controls="main-navigation"
            onClick={() => setMenuOpen((isOpen) => !isOpen)}
          >
            {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          </button>

          <nav
            className={`${
              menuOpen ? "flex" : "hidden"
            } absolute left-4 right-4 top-16 flex-col gap-3 rounded-2xl border border-zinc-200/80 bg-white/95 p-4 backdrop-blur-2xl shadow-xl md:static md:flex md:flex-row md:items-center md:gap-6 md:border-0 md:bg-transparent md:p-0 md:shadow-none`}
            id="main-navigation"
            aria-label="Main navigation"
          >
            <a
              href="#services"
              onClick={closeMenu}
              className="text-sm font-medium text-[#424245] hover:text-[#1d1d1f] transition-colors"
            >
              Services
            </a>
            <a
              href="#request-pipeline"
              onClick={closeMenu}
              className="text-sm font-medium text-[#424245] hover:text-[#1d1d1f] transition-colors"
            >
              Request Pipeline
            </a>
            <a
              href="#contact"
              onClick={closeMenu}
              className="text-sm font-medium text-[#424245] hover:text-[#1d1d1f] transition-colors"
            >
              Support
            </a>
            <a
              href="#about"
              onClick={closeMenu}
              className="text-sm font-medium text-[#424245] hover:text-[#1d1d1f] transition-colors"
            >
              About Us
            </a>
            {user ? (
              <Link
                to={isUserAdmin ? "/admin" : "/login"}
                onClick={closeMenu}
                className="text-sm font-semibold text-[#1d1d1f] underline underline-offset-4 hover:opacity-75 transition-opacity"
              >
                {isUserAdmin ? "Admin Dashboard" : (profile?.full_name ?? "My Account")}
              </Link>
            ) : (
              <Link
                to="/login"
                onClick={closeMenu}
                className="text-sm font-medium text-[#424245] hover:text-[#1d1d1f] transition-colors"
              >
                Login
              </Link>
            )}
            <a
              href="#request-pipeline"
              onClick={closeMenu}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#1d1d1f] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#333336] transition-all"
            >
              Check Availability
            </a>
          </nav>
        </div>
      </header>

      <main id="main-content">
        {/* Full-Bleed White & Charcoal Apple Glassmorphism Hero Section */}
        <section
          className="relative w-full overflow-hidden bg-gradient-to-b from-white via-[#fafafa] to-[#f5f5f7] border-b border-zinc-200/70 pt-10 pb-14 sm:pt-14 sm:pb-18"
          aria-labelledby="hero-title"
        >
          <div
            className="pointer-events-none absolute -top-24 left-1/3 h-96 w-96 -translate-x-1/2 rounded-full bg-zinc-200/60 blur-[120px]"
            aria-hidden="true"
          />

          <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-5 space-y-5 z-10">
              <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200/90 bg-white/80 px-3.5 py-1 text-xs font-medium text-[#424245] backdrop-blur-md shadow-sm">
                Introducing FlameCare Smart Pipeline
              </div>

              <h1
                id="hero-title"
                className="text-4xl font-bold tracking-tight text-[#1d1d1f] sm:text-5xl lg:text-[3.4rem] leading-[1.06]"
              >
                The most reliable
                <br />
                pipeline gas.
                <br />
                <span className="text-[#6e6e73]">Now for your home.</span>
              </h1>

              <p className="max-w-md text-sm text-[#424245] sm:text-base leading-relaxed">
                Safe, uninterrupted residential gas delivery with precision pressure
                control, automated shut-off valves, and neat concealed routing engineered
                for modern Hyderabad homes.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <a
                  href="#request-pipeline"
                  className="inline-flex items-center gap-2 rounded-full bg-[#1d1d1f] px-6 py-3 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.16)] hover:bg-[#333336] transition-all"
                >
                  Connect Your Home
                </a>
                <a
                  href="#request-pipeline"
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/90 bg-white/75 px-5 py-3 text-sm font-medium text-[#1d1d1f] backdrop-blur-xl shadow-sm hover:bg-white transition-all"
                >
                  Check coverage <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-zinc-200/80 pt-5 max-w-md">
                <div>
                  <p className="text-lg font-semibold text-[#1d1d1f]">0.22 bar</p>
                  <p className="text-[11px] text-[#6e6e73]">Precision low-pressure flow</p>
                </div>
                <div>
                  <p className="text-lg font-semibold text-[#1d1d1f]">24/7</p>
                  <p className="text-[11px] text-[#6e6e73]">Automatic leak prevention</p>
                </div>
                <div>
                  <p className="text-lg font-semibold text-[#1d1d1f]">99.99%</p>
                  <p className="text-[11px] text-[#6e6e73]">Uninterrupted supply</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 relative">
              <div className="relative mx-auto max-w-3xl rounded-3xl overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.14)] border border-zinc-200/80 bg-[#12151c]">
                <img
                  src="/hero-home-pipeline.jpg"
                  alt="FlameCare 3D cutaway of a modern home with underground gas meter and kitchen pipeline"
                  className="w-full h-auto object-cover"
                />

                {/* Apple Light Frosted Glass Badge: Smart Meter */}
                <div className="hidden sm:flex items-center gap-3 rounded-2xl border border-white/80 bg-white/80 px-4 py-3 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.14)] absolute left-4 top-6">
                  <svg className="h-9 w-9 -rotate-90 shrink-0" viewBox="0 0 36 36" aria-hidden="true">
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      className="text-zinc-300"
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeDasharray="64 88"
                      strokeLinecap="round"
                      className="text-[#1d1d1f]"
                    />
                  </svg>
                  <div>
                    <p className="text-[10px] font-medium text-[#6e6e73]">
                      FlameCare Smart Meter
                    </p>
                    <p className="text-base font-bold text-[#1d1d1f] leading-tight">
                      18.4 m³
                    </p>
                    <p className="text-[10px] text-[#6e6e73]">Current flow: 0.12 m³/h</p>
                  </div>
                </div>

                {/* Apple Light Frosted Glass Badge: Safety Status */}
                <div className="hidden sm:block rounded-2xl border border-white/80 bg-white/80 px-4 py-2.5 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.14)] absolute right-4 top-5">
                  <p className="text-[11px] font-semibold text-[#1d1d1f]">Safety Status</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#424245]">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                    <span className="text-emerald-700 font-semibold">Secure</span> · No Leaks · 0.22 bar
                  </p>
                </div>

                {/* Apple Light Frosted Glass Badge: Optimal Home Pressure */}
                <div className="hidden sm:block rounded-2xl border border-white/80 bg-white/80 px-4 py-2.5 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.14)] absolute right-4 bottom-5 w-44">
                  <p className="text-[10px] font-semibold text-[#1d1d1f] mb-1">
                    Optimal Home Pressure
                  </p>
                  <svg viewBox="0 0 140 32" className="w-full h-7 text-[#1d1d1f]" aria-hidden="true">
                    <path
                      d="M2 22 C 20 8, 36 28, 56 16 C 76 4, 92 26, 112 14 C 122 9, 130 16, 138 14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-10 py-10">
          {/* Services Section — Light Apple Frosted Glassmorphism */}
          <section id="services" aria-labelledby="services-title">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between mb-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-[#6e6e73]">
                  What We Build
                </p>
                <h2 id="services-title" className="text-2xl font-bold tracking-tight text-[#1d1d1f] sm:text-3xl">
                  Engineered for every type of home.
                </h2>
              </div>
              <p className="text-sm text-[#424245] max-w-md">
                Clean routing, durable fittings, and zero guesswork from first visit to final flame.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {services.map((service) => (
                <article
                  key={service.number}
                  className="group rounded-3xl border border-white/90 bg-white/70 p-6 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.05)] transition-all hover:-translate-y-0.5 hover:bg-white/90 hover:shadow-[0_12px_40px_rgba(0,0,0,0.08)]"
                >
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-xs font-bold tracking-wider text-[#1d1d1f]">
                      {service.number}
                    </span>
                    <span className="rounded-full border border-zinc-200/80 bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-[#424245]">
                      {service.detail}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-[#1d1d1f]">{service.title}</h3>
                  <p className="mt-2 text-sm text-[#424245] leading-relaxed">
                    {service.description}
                  </p>
                </article>
              ))}
            </div>
          </section>

          {/* Request Pipeline Form — Light Apple Frosted Glassmorphism */}
          <section id="request-pipeline" aria-labelledby="request-pipeline-title">
            <div className="rounded-3xl border border-white/90 bg-white/70 p-6 sm:p-8 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.06)]">
              <div className="grid gap-8 lg:grid-cols-12">
                <div className="lg:col-span-5 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#6e6e73]">
                    Request Pipeline
                  </p>
                  <h2
                    id="request-pipeline-title"
                    className="text-2xl font-bold tracking-tight text-[#1d1d1f] sm:text-3xl"
                  >
                    Book your home pipeline visit.
                  </h2>
                  <p className="text-sm text-[#424245] leading-relaxed">
                    Share your name, area, and full address. Our FlameCare team will review and
                    approve your request for an on-site inspection.
                  </p>

                  <div className="space-y-2.5 pt-2">
                    {steps.map((step) => (
                      <div
                        key={step.number}
                        className="flex items-start gap-3 rounded-2xl border border-zinc-200/70 bg-white/60 p-3.5 backdrop-blur-md"
                      >
                        <span className="text-xs font-bold text-[#1d1d1f] mt-0.5">
                          {step.number}
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-[#1d1d1f]">{step.title}</p>
                          <p className="text-xs text-[#6e6e73]">{step.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-7">
                  {submittedRef ? (
                    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50/80 p-6 backdrop-blur-md space-y-4">
                      <div className="flex items-center gap-2.5 text-emerald-800">
                        <CheckCircle2 size={22} />
                        <h3 className="text-lg font-semibold">Pipeline Request Received!</h3>
                      </div>
                      <p className="text-sm text-[#1d1d1f]">
                        Your reference number is{" "}
                        <strong className="font-mono">{submittedRef}</strong>. Our FlameCare team
                        will review and approve your request shortly.
                      </p>
                      <div className="flex flex-wrap gap-3">
                        <a
                          href={buildWhatsAppLink(whatsappNumber, {
                            referenceNumber: submittedRef,
                          })}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 rounded-full bg-[#1d1d1f] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#333336]"
                        >
                          Send Reference on WhatsApp <ArrowUpRight size={14} />
                        </a>
                        <button
                          type="button"
                          onClick={() => setSubmittedRef(null)}
                          className="rounded-full border border-zinc-300 bg-white/80 px-5 py-2.5 text-xs font-medium text-[#1d1d1f] hover:bg-white"
                        >
                          Submit another request
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={(e) => void handleRequestSubmit(e)} className="space-y-3.5">
                      {submitError && (
                        <div
                          role="alert"
                          className="rounded-xl border border-red-300 bg-red-50/90 p-3 text-sm text-red-700"
                        >
                          {submitError}
                        </div>
                      )}

                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label htmlFor="req-name" className="text-xs font-medium text-[#424245]">
                            Full Name *
                          </label>
                          <input
                            id="req-name"
                            type="text"
                            required
                            placeholder="Your full name"
                            value={form.name}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, name: e.target.value }))
                            }
                            className="w-full rounded-xl border border-zinc-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-zinc-400 focus:border-[#1d1d1f] focus:bg-white focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="req-phone" className="text-xs font-medium text-[#424245]">
                            Phone / WhatsApp Number
                          </label>
                          <input
                            id="req-phone"
                            type="tel"
                            placeholder="e.g. 9848012345"
                            value={form.phone}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, phone: e.target.value }))
                            }
                            className="w-full rounded-xl border border-zinc-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-zinc-400 focus:border-[#1d1d1f] focus:bg-white focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label htmlFor="req-area" className="text-xs font-medium text-[#424245]">
                            Area / Locality *
                          </label>
                          <input
                            id="req-area"
                            type="text"
                            required
                            placeholder="e.g. Gachibowli, Kondapur, Madhapur"
                            value={form.area}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, area: e.target.value }))
                            }
                            className="w-full rounded-xl border border-zinc-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-zinc-400 focus:border-[#1d1d1f] focus:bg-white focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="req-property" className="text-xs font-medium text-[#424245]">
                            Property Type
                          </label>
                          <select
                            id="req-property"
                            value={form.propertyType}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                propertyType: e.target.value as PropertyType,
                              }))
                            }
                            className="w-full rounded-xl border border-zinc-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-[#1d1d1f] focus:border-[#1d1d1f] focus:bg-white focus:outline-none"
                          >
                            <option value="independent_home">Independent Home</option>
                            <option value="villa">Villa</option>
                            <option value="apartment_flat">Apartment Flat</option>
                            <option value="apartment_project">Apartment Project</option>
                            <option value="other">Other</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="req-address" className="text-xs font-medium text-[#424245]">
                          Full Address *
                        </label>
                        <textarea
                          id="req-address"
                          required
                          rows={2}
                          placeholder="House / Flat No., Street, Landmark"
                          value={form.address}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, address: e.target.value }))
                          }
                          className="w-full rounded-xl border border-zinc-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-zinc-400 focus:border-[#1d1d1f] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label htmlFor="req-type" className="text-xs font-medium text-[#424245]">
                            Service Needed
                          </label>
                          <select
                            id="req-type"
                            value={form.requestType}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                requestType: e.target.value as RequestType,
                              }))
                            }
                            className="w-full rounded-xl border border-zinc-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-[#1d1d1f] focus:border-[#1d1d1f] focus:bg-white focus:outline-none"
                          >
                            <option value="new_installation">New Installation</option>
                            <option value="site_assessment">Site Assessment</option>
                            <option value="service_support">Service &amp; Inspection</option>
                            <option value="other">Other</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="req-notes" className="text-xs font-medium text-[#424245]">
                            Notes (optional)
                          </label>
                          <input
                            id="req-notes"
                            type="text"
                            placeholder="Preferred visit time or details"
                            value={form.notes}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, notes: e.target.value }))
                            }
                            className="w-full rounded-xl border border-zinc-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-zinc-400 focus:border-[#1d1d1f] focus:bg-white focus:outline-none"
                          />
                        </div>
                      </div>

                      <label className="flex items-start gap-2 text-xs text-[#6e6e73]">
                        <input
                          type="checkbox"
                          checked={form.consent}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, consent: e.target.checked }))
                          }
                          className="mt-0.5 accent-[#1d1d1f]"
                        />
                        I agree to let FlameCare contact me by phone, WhatsApp, or email
                        regarding this pipeline request.
                      </label>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#1d1d1f] px-7 py-3 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.14)] hover:bg-[#333336] disabled:opacity-60 transition-all"
                      >
                        {submitting
                          ? "Submitting request..."
                          : user
                            ? "Submit Pipeline Request"
                            : "Sign in with Google & Submit Request"}
                        <ArrowUpRight size={16} aria-hidden="true" />
                      </button>
                    </form>
                  )}

                  {user && (myRequestsQuery.data?.length ?? 0) > 0 && (
                    <div className="mt-6 rounded-2xl border border-zinc-200/80 bg-white/60 p-4 backdrop-blur-md space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#424245]">
                        Your Submitted Requests
                      </h3>
                      <div className="space-y-2">
                        {myRequestsQuery.data!.map((req) => {
                          const badge = formatClientStatus(req.status);
                          return (
                            <div
                              key={req.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 bg-white/80 px-3.5 py-2.5 text-xs"
                            >
                              <div>
                                <span className="font-mono font-semibold text-[#1d1d1f]">
                                  {req.reference_number}
                                </span>
                                <span className="mx-2 text-zinc-300">·</span>
                                <span className="text-[#424245]">
                                  {req.locality} — {req.address}
                                </span>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
                                  badge.tone === "approved"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : badge.tone === "closed"
                                      ? "bg-red-100 text-red-800"
                                      : "bg-zinc-200/80 text-[#1d1d1f]"
                                }`}
                              >
                                {badge.tone === "approved" ? (
                                  <CheckCircle2 size={12} />
                                ) : badge.tone === "closed" ? (
                                  <XCircle size={12} />
                                ) : (
                                  <Clock size={12} />
                                )}
                                {badge.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Contact Section — Matching Highlighted Light Glassmorphism WhatsApp & Email Buttons */}
          <section id="contact" aria-labelledby="contact-title">
            <div className="rounded-3xl border border-white/90 bg-white/70 p-7 sm:p-10 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.06)]">
              <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-6 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#6e6e73]">
                    Direct FlameCare Support
                  </p>
                  <h2 id="contact-title" className="text-2xl font-bold tracking-tight text-[#1d1d1f] sm:text-3xl">
                    Ready to talk to our team?
                  </h2>
                  <p className="text-sm text-[#424245] max-w-md">
                    Reach {ownerName} and the FlameCare team instantly via WhatsApp or Email.
                  </p>
                </div>

                <div className="lg:col-span-6 grid gap-3 sm:grid-cols-2">
                  {whatsappHref && (
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noreferrer"
                      className="group flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/90 bg-white/80 px-5 py-4 text-[#1d1d1f] backdrop-blur-2xl shadow-[0_8px_28px_rgba(0,0,0,0.07)] transition-all hover:-translate-y-0.5 hover:bg-white hover:shadow-[0_12px_36px_rgba(0,0,0,0.1)]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1d1d1f] text-white">
                          <MessageCircle size={18} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1d1d1f]">Chat on WhatsApp</p>
                          <p className="text-xs text-[#6e6e73] truncate">+91 {ownerMobile}</p>
                        </div>
                      </div>
                      <ArrowUpRight
                        size={17}
                        className="shrink-0 text-[#6e6e73] group-hover:text-[#1d1d1f]"
                        aria-hidden="true"
                      />
                    </a>
                  )}

                  {emailHref && (
                    <a
                      href={emailHref}
                      className="group flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/90 bg-white/80 px-5 py-4 text-[#1d1d1f] backdrop-blur-2xl shadow-[0_8px_28px_rgba(0,0,0,0.07)] transition-all hover:-translate-y-0.5 hover:bg-white hover:shadow-[0_12px_36px_rgba(0,0,0,0.1)]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1d1d1f] text-white">
                          <Mail size={18} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1d1d1f]">Email FlameCare</p>
                          <p className="text-xs text-[#6e6e73] truncate">{supportEmail}</p>
                        </div>
                      </div>
                      <ArrowUpRight
                        size={17}
                        className="shrink-0 text-[#6e6e73] group-hover:text-[#1d1d1f]"
                        aria-hidden="true"
                      />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* About Us Section — Last Section Before Footer */}
          <section id="about" aria-labelledby="about-title">
            <div className="rounded-3xl border border-white/90 bg-white/70 p-6 sm:p-8 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.06)]">
              <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-7 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#6e6e73]">
                    About Us
                  </p>
                  <h2
                    id="about-title"
                    className="text-2xl font-bold tracking-tight text-[#1d1d1f] sm:text-3xl"
                  >
                    Built on residential safety, precision, and trust.
                  </h2>
                  <div className="space-y-2 text-sm text-[#424245] leading-relaxed">
                    <p>
                      FlameCare is Hyderabad&apos;s dedicated residential gas-pipeline engineering and
                      safety service, built to replace heavy cylinder handling with clean, uninterrupted kitchen gas.
                    </p>
                    <p>
                      Every installation is custom-planned for independent homes, villas, and apartment
                      communities using ISI-certified copper and GI piping with neat, aesthetic routing.
                    </p>
                    <p>
                      Before handover, our technicians perform multi-stage pressure and leak-detection
                      tests so your family can cook with complete peace of mind every day.
                    </p>
                    <p>
                      From brand-new home connections and multi-unit layouts to valve upgrades and
                      routine safety inspections, we handle every step with full transparency.
                    </p>
                    <p>
                      Led personally with responsive local support, FlameCare guarantees fast site
                      assessments, tidy execution, and dependable after-installation care.
                    </p>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="rounded-2xl border border-zinc-200/80 bg-white/80 p-6 backdrop-blur-xl shadow-sm space-y-4">
                    <div className="flex items-center gap-3 border-b border-zinc-200/70 pb-4">
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1d1d1f] text-white">
                        <User size={20} aria-hidden="true" />
                      </span>
                      <div>
                        <p className="text-xs uppercase tracking-wider text-[#6e6e73] font-semibold">
                          Owner &amp; Founder
                        </p>
                        <p className="text-lg font-bold text-[#1d1d1f]">{ownerName}</p>
                      </div>
                    </div>

                    <div className="space-y-2.5 text-sm">
                      <a
                        href={`tel:+91${ownerMobile}`}
                        className="flex items-center gap-3 rounded-xl border border-zinc-200/80 bg-white/70 px-4 py-2.5 text-[#1d1d1f] hover:bg-white transition-colors"
                      >
                        <Phone size={16} className="text-[#1d1d1f] shrink-0" />
                        <span>+91 {ownerMobile}</span>
                      </a>
                      <a
                        href={emailHref}
                        className="flex items-center gap-3 rounded-xl border border-zinc-200/80 bg-white/70 px-4 py-2.5 text-[#1d1d1f] hover:bg-white transition-colors"
                      >
                        <Mail size={16} className="text-[#1d1d1f] shrink-0" />
                        <span className="truncate">{supportEmail}</span>
                      </a>
                      <div className="flex items-center gap-3 rounded-xl border border-zinc-200/80 bg-white/70 px-4 py-2.5 text-[#424245]">
                        <MapPin size={16} className="text-[#1d1d1f] shrink-0" />
                        <span>Hyderabad, Telangana</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-zinc-200/80 bg-white/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-xs text-[#6e6e73] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2 font-semibold text-[#1d1d1f]">
            <Flame size={15} className="text-[#1d1d1f]" aria-hidden="true" />
            <span>
              {businessName} · Owner: {ownerName}
            </span>
          </div>
          <span>
            © {new Date().getFullYear()} {businessName} · Website built by{" "}
            <strong className="text-[#1d1d1f]">CodeWrap</strong>
          </span>
        </div>
      </footer>
    </div>
  );
}
