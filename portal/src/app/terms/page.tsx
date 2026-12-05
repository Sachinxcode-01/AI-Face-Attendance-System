import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Scale } from "lucide-react";
import { COMPANY_CONTACT } from "@/lib/constants";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms governing use of the SmartFace Portal, institutional data ownership, biometric consent responsibilities, and security reporting.",
};

const SECTIONS = [
  {
    heading: "1. Scope: Open-Source & Institutional Portal",
    body: [
      "The SmartFace source code repository is published under the MIT License for self-hosted evaluation and institutional deployment. These Terms govern use of this hosted portal and evaluation services.",
    ],
  },
  {
    heading: "2. Institutional Data Ownership & Export",
    body: [
      "Deploying institutions retain ownership of their student and faculty rosters, biometric templates, attendance records, and audit logs, and may export their records in CSV, ICS, or JSON formats via authorized endpoints.",
    ],
  },
  {
    heading: "3. Acceptable Use & Biometric Consent Responsibilities",
    body: [
      "Users may not use SmartFace for unauthorized surveillance outside enrolled campus populations, attempt to bypass authentication or rate limits, or probe endpoints without authorization.",
      "Deploying institutions act as data controllers for their students and staff and are responsible for obtaining informed biometric consent, providing non-biometric alternatives (rotating QR or manual roster recording), and obtaining guardian consent where required for minors.",
    ],
  },
  {
    heading: "4. Service Availability",
    body: [
      "Public demonstration and evaluation environments are provided on an as-is, best-effort basis without contractual uptime guarantees unless covered by an executed institutional agreement.",
    ],
  },
  {
    heading: "5. Security & Vulnerability Reporting",
    body: [
      `SmartFace implements transport security headers, role-based access controls, password hashing, rate limiting, and audit logging. Suspected security vulnerabilities should be reported privately to ${COMPANY_CONTACT.supportEmail}.`,
    ],
  },
  {
    heading: "6. Contact",
    body: [
      `Questions regarding licensing or legal notices should be sent to ${COMPANY_CONTACT.legalEmail} (${COMPANY_CONTACT.developer}, ${COMPANY_CONTACT.location}, Phone: ${COMPANY_CONTACT.phoneFormatted}).`,
    ],
  },
];

export default function TermsPage() {
  return (
    <main className="relative min-h-screen bg-[#050507] pb-24 pt-16 sm:pt-24">
      <div className="relative mx-auto w-full max-w-[46rem] px-6">
        <div className="mb-8 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-surface px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-mid transition hover:border-white/20 hover:text-hi"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Portal Gateway
          </Link>
          <Link
            href="/auth/register"
            className="font-mono text-[11px] uppercase tracking-wider text-accent hover:text-accent2 transition-colors"
          >
            Back to Sign Up →
          </Link>
        </div>

        <p className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-accent">
          <Scale className="h-4 w-4" strokeWidth={1.8} />
          Legal
        </p>
        <h1 className="mt-4 font-display text-3xl font-medium tracking-[-0.03em] text-hi sm:text-5xl">
          Terms of Service
        </h1>
        <p className="mt-4 text-[15px] leading-relaxed text-mid">
          Terms governing access to the SmartFace unified campus attendance portal.
        </p>

        <div className="mt-10 space-y-8">
          {SECTIONS.map((section) => (
            <section key={section.heading} className="card-surface p-6">
              <h2 className="font-display text-lg font-medium tracking-tight text-hi">
                {section.heading}
              </h2>
              {section.body.map((paragraph) => (
                <p key={paragraph.slice(0, 28)} className="mt-3 text-[14.5px] leading-relaxed text-mid">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        <div className="mt-12 pt-8 border-t border-[var(--hairline)] flex flex-wrap items-center justify-between gap-4 font-mono text-[11px] text-faint">
          <Link href="/privacy" className="text-accent hover:underline">
            View Privacy Policy
          </Link>
          <span>{COMPANY_CONTACT.name}</span>
        </div>
      </div>
    </main>
  );
}
