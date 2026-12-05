import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { COMPANY_CONTACT } from "@/lib/constants";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "SmartFace data lifecycle for camera frames, enrollment images, 512-D embeddings, security snapshots, attendance records, audit logs, and AI conversations.",
};

const SECTIONS = [
  {
    heading: "1. Biometric & Operational Data Lifecycle",
    body: [
      "Live Camera Frames (API Verification): When a user verifies via /attendance/mark/face, the Express gateway holds the upload in memory (up to 5 MB) and forwards it to the FastAPI AI service (/v1/face/verify). FastAPI decodes the image in memory and clears image_bytes in a finally block without persisting raw verification frames to disk.",
      "Enrollment & Face Embeddings: Self-service API enrollment (/auth/register-biometric) extracts a 512-dimensional L2-normalized float vector in memory and stores only the vector, vector_version, and consent metadata in MongoDB (BiometricProfile). Profile avatars uploaded via /auth/upload-avatar are stored as WebP files on the backend.",
      "Important Note on Embeddings: 512-dimensional face embeddings are not raw photographs, but they are biometric templates derived from a person's face and are treated and protected as sensitive biometric personal data.",
      "Attendance Records, Profiles, Audit Logs & AI Conversations: Attendance check-ins, user profiles, leave requests, attendance correction disputes, audit logs, and Nexa AI conversation messages are persisted in MongoDB under tenant isolation.",
    ],
  },
  {
    heading: "2. Collection Purpose & Processing",
    body: [
      "Data is collected solely to record and verify campus attendance, calculate deterministic attendance eligibility, manage leaves and disputes, notify linked parents/guardians, and maintain security audit trails.",
      "We do not sell personal or biometric data, do not display third-party advertising, and do not train shared public AI models on institutional embeddings or attendance records. When Nexa AI uses external LLM inference, prompts strip direct PII and pass only aggregate statistics.",
    ],
  },
  {
    heading: "3. Security Controls & Authorized Access",
    body: [
      "Access is gated by JWT access tokens, httpOnly refresh cookies tracked in UserSession, salted password hashing, and role-based access control across Student, Teacher, Admin, Parent (requiring confirmed ward linking), and Super Admin roles.",
      "Transport encryption (HTTPS/TLS) protects data in transit, and mobile offline queues encrypt buffered records locally with AES-256 and HMAC-SHA256.",
    ],
  },
  {
    heading: "4. Consent, Withdrawal, Alternatives & Corrections",
    body: [
      "Biometric enrollment requires explicit opt-in consent. Users may withdraw consent and delete their stored 512-D template at any time via account biometric settings (DELETE /auth/biometric).",
      "Students who opt out of facial recognition can mark attendance using the instructor's 20-second rotating HMAC-SHA256 QR code or faculty/admin manual roster recording, and can submit attendance correction disputes for review.",
    ],
  },
  {
    heading: "5. Retention, Data Export & Deletion",
    body: [
      "Users can export their profile, biometric metadata (excluding raw embeddings), leave applications, and disputes via GET /auth/privacy/export, delete Nexa AI conversations, or submit an account deletion request via POST /auth/privacy/delete-request.",
    ],
  },
  {
    heading: "6. Contact",
    body: [
      `Privacy inquiries, export assistance, or deletion questions can be directed to ${COMPANY_CONTACT.privacyEmail} (${COMPANY_CONTACT.developer}, ${COMPANY_CONTACT.location}, Phone: ${COMPANY_CONTACT.phoneFormatted}).`,
    ],
  },
];

export default function PrivacyPage() {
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
          <ShieldCheck className="h-4 w-4" strokeWidth={1.8} />
          Legal &amp; Biometric Privacy
        </p>
        <h1 className="mt-4 font-display text-3xl font-medium tracking-[-0.03em] text-hi sm:text-5xl">
          Privacy Policy
        </h1>
        <p className="mt-4 text-[15px] leading-relaxed text-mid">
          Clear disclosure of SmartFace data handling across web, mobile, API, and biometric verification workflows.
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
          <Link href="/terms" className="text-accent hover:underline">
            View Terms &amp; Conditions
          </Link>
          <span>{COMPANY_CONTACT.name}</span>
        </div>
      </div>
    </main>
  );
}
