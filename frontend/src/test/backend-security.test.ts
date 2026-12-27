import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildMailtoLink,
  buildWhatsAppLink,
  feedbackSchema,
  generalEnquirySchema,
  installationRequestSchema,
} from "../lib/gas-pipeline-validation";

const ROOT = process.cwd();

function readMigrationSql(): string {
  const dir = join(ROOT, "../database/migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .join("\n");
}

describe("Backend Schema & Security Invariants", () => {
  const sql = readMigrationSql();

  it("contains zero payment-related tables, columns, or packages", () => {
    const forbidden = [
      "create table public.payments",
      "create table public.orders",
      "create table public.invoices",
      "create table public.transactions",
      "create table public.subscriptions",
      "payment_status",
      "checkout",
      "refund",
    ];
    for (const term of forbidden) {
      expect(sql.toLowerCase()).not.toContain(term);
    }

    const pkg = readFileSync(join(ROOT, "package.json"), "utf8").toLowerCase();
    expect(pkg).not.toContain("stripe");
    expect(pkg).not.toContain("razorpay");
  });

  it("enables RLS on every exposed application table", () => {
    const tables = [
      "profiles",
      "installation_requests",
      "request_attachments",
      "request_activity",
      "feedback",
      "general_enquiries",
      "business_settings",
      "rate_limits",
      "export_audit_logs",
    ];
    for (const table of tables) {
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
    }
  });

  it("enforces role protection and server-side reference_number generation", () => {
    expect(sql).toContain("create or replace function public.protect_profile_fields()");
    expect(sql).toContain("Permission denied: cannot modify role");
    expect(sql).toContain("create or replace function public.prepare_installation_request()");
    expect(sql).toContain("HYD-");
  });

  it("keeps request-attachments bucket private and blocks executables", () => {
    expect(sql).toContain("'request-attachments'");
    expect(sql).toContain("false");
    expect(sql).toContain("10485760");
    expect(sql).toContain("exe|bat|cmd|sh|js");
  });

  it("enforces feedback only on owned completed requests", () => {
    expect(sql).toContain("Feedback can only be submitted after the request status is completed");
    expect(sql).toContain("r.status = 'completed'");
  });
});

describe("Frontend Validation & Contact Helpers", () => {
  it("requires explicit contact_consent for installation requests", () => {
    const invalid = installationRequestSchema.safeParse({
      request_type: "new_installation",
      property_type: "villa",
      address: "Plot 12, Jubilee Hills",
      locality: "Jubilee Hills",
      contact_consent: false,
    });
    expect(invalid.success).toBe(false);
  });

  it("validates general enquiries require email or phone and captcha_token", () => {
    const missingContact = generalEnquirySchema.safeParse({
      full_name: "Ananya Reddy",
      message: "Need pipeline inspection in Madhapur.",
      captcha_token: "token-123",
    });
    expect(missingContact.success).toBe(false);

    const valid = generalEnquirySchema.safeParse({
      full_name: "Ananya Reddy",
      phone: "+919848111001",
      message: "Need pipeline inspection in Madhapur.",
      captcha_token: "token-123",
    });
    expect(valid.success).toBe(true);
  });

  it("validates feedback rating between 1 and 5", () => {
    expect(
      feedbackSchema.safeParse({
        request_id: "33333333-3333-4333-8333-333333333306",
        rating: 6,
      }).success
    ).toBe(false);
  });

  it("builds wa.me and mailto links with request reference", () => {
    const wa = buildWhatsAppLink("+91 98490-12345", {
      referenceNumber: "HYD-2026-000001",
      locality: "Gachibowli",
    });
    expect(wa).toContain("https://wa.me/919849012345?text=");
    expect(wa).toContain("HYD-2026-000001");

    const mail = buildMailtoLink("support@deccansafeline.in", {
      referenceNumber: "HYD-2026-000001",
    });
    expect(mail).toContain("mailto:support%40deccansafeline.in");
    expect(mail).toContain("HYD-2026-000001");
  });
});
