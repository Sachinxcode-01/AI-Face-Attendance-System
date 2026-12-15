'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import {
  CheckCircle2,
  Mail,
  Building2,
  GraduationCap,
  BellRing,
  ScanFace,
  QrCode,
  ArrowRight,
  Lock,
} from 'lucide-react';

export function StudentOnboardingView() {
  const { user, refreshProfile } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();

  const [step, setStep] = useState(0);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState({ email: true, push: true, in_app: true, shortage_alerts: true });
  const [language, setLanguage] = useState(user?.language_preference || 'English');
  const [finishing, setFinishing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; msg: string } | null>(null);

  const { data: enrolmentRes, isLoading } = useQuery({
    queryKey: studentKeys.enrolment(user?.email),
    queryFn: ({ signal }) => api.student.enrolment(signal),
    enabled: Boolean(user?.email),
    staleTime: 30_000,
    select: (res) => res?.data,
  });

  const { data: bioStatus } = useQuery({
    queryKey: studentKeys.biometricStatus(user?.email),
    queryFn: ({ signal }) => api.auth.biometricStatus(signal),
    enabled: Boolean(user?.email),
    staleTime: 30_000,
  });

  const steps = [
    { key: 'identity', title: 'Account & Email Verification', icon: Mail },
    { key: 'enrolment', title: 'Academic Profile & Enrolment', icon: GraduationCap },
    { key: 'preferences', title: 'Notifications & Language', icon: BellRing },
    { key: 'checkin', title: 'Attendance Methods (QR & Optional Biometrics)', icon: ScanFace },
  ];

  const handleSendOtp = async () => {
    if (!user?.email) return;
    setOtpBusy(true);
    setStatusMsg(null);
    try {
      await api.auth.sendVerification(user.email);
      setOtpSent(true);
      setStatusMsg({ ok: true, msg: `Verification code sent to ${user.email}.` });
    } catch (err) {
      setStatusMsg({ ok: false, msg: err instanceof ApiError ? err.message : 'Failed to send verification code.' });
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!user?.email || otpCode.trim().length < 4) return;
    setOtpBusy(true);
    setStatusMsg(null);
    try {
      await api.auth.verifyEmail(user.email, otpCode.trim());
      await refreshProfile();
      setStatusMsg({ ok: true, msg: 'Email verified successfully.' });
    } catch (err) {
      setStatusMsg({ ok: false, msg: err instanceof ApiError ? err.message : 'Invalid or expired verification code.' });
    } finally {
      setOtpBusy(false);
    }
  };

  const handleCompleteOnboarding = async () => {
    setFinishing(true);
    setStatusMsg(null);
    try {
      await api.auth.updateNotificationPreferences(notifPrefs);
      await api.student.updateProfile({
        language_preference: language,
        setup_completed: true,
      });
      await refreshProfile();
      if (user?.email) {
        await qc.invalidateQueries({ queryKey: studentKeys.dashboard(user.email) });
      }
      router.push('/student');
    } catch (err) {
      setStatusMsg({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to save setup preferences.' });
    } finally {
      setFinishing(false);
    }
  };

  const activeEnr = enrolmentRes?.active_enrolment;
  const regSubjects: any[] = enrolmentRes?.registered_subjects || [];

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Onboarding & Setup"
          title="Student Academic Setup"
          subtitle="Verify your institutional account, review your administration-assigned academic enrolment, and configure check-in and notification preferences."
          actions={
            <Badge tone={user?.setup_completed ? 'success' : 'info'}>
              {user?.setup_completed ? 'Setup Complete' : `Step ${step + 1} of ${steps.length}`}
            </Badge>
          }
        />

        {/* Stepper */}
        <div className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-4">
          {steps.map((s, idx) => {
            const Icon = s.icon;
            const active = idx === step;
            const done = idx < step;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setStep(idx)}
                className={`rounded-[8px] border p-3.5 text-left transition ${
                  active
                    ? 'border-accent bg-accent/15 text-hi'
                    : done
                      ? 'border-emerald-500/30 bg-emerald-500/[0.06] text-hi'
                      : 'border-edge bg-surface/40 text-mid hover:border-edge-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider">Step 0{idx + 1}</span>
                  {done ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <Icon className="h-4 w-4 text-accent" />}
                </div>
                <p className="mt-1.5 text-xs font-semibold">{s.title}</p>
              </button>
            );
          })}
        </div>

        {statusMsg && (
          <Card className={`mb-5 p-4 text-xs ${statusMsg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300'}`}>
            {statusMsg.msg}
          </Card>
        )}

        {isLoading ? (
          <SkeletonCard />
        ) : (
          <Card className="p-6 space-y-5">
            {step === 0 && (
              <>
                <CardHeader
                  icon={<Mail className="h-5 w-5 text-accent" />}
                  title="Identity & Email Verification"
                  subtitle="Institutional authentication and contact confirmation"
                  right={<Badge tone={user?.email_verified ? 'success' : 'warning'}>{user?.email_verified ? 'Verified' : 'Pending Verification'}</Badge>}
                />
                <div className="rounded-[6px] border border-edge bg-surface/50 p-4 text-xs space-y-2">
                  <p><span className="text-faint font-mono uppercase text-[10px] block">Registered Email</span><span className="text-hi font-semibold">{user?.email || 'â€”'}</span></p>
                  <p><span className="text-faint font-mono uppercase text-[10px] block">Institutional Role</span><span className="text-hi font-semibold capitalize">{user?.role || 'student'}</span></p>
                </div>

                {!user?.email_verified && (
                  <div className="rounded-[6px] border border-amber-500/25 bg-amber-500/[0.05] p-4 space-y-3">
                    <p className="text-xs text-mid">Verify your institutional email address to enable security recovery and official leave notifications.</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="secondary" loading={otpBusy} onClick={handleSendOtp} className="min-h-0 h-9 px-3.5 text-xs">
                        {otpSent ? 'Resend Verification Code' : 'Send Verification Code'}
                      </Button>
                      {otpSent && (
                        <>
                          <input
                            type="text"
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value)}
                            placeholder="Enter OTP"
                            className="input-bytune h-9 px-3 text-xs w-36"
                          />
                          <Button loading={otpBusy} onClick={handleVerifyOtp} className="min-h-0 h-9 px-4 text-xs">
                            Verify Email
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {step === 1 && (
              <>
                <CardHeader
                  icon={<Building2 className="h-5 w-5 text-accent" />}
                  title="Official Academic Profile & Enrolment"
                  subtitle="Assigned exclusively by authorised institutional administration"
                  right={<Badge tone="neutral"><Lock className="h-3 w-3 mr-1" /> Admin Governed</Badge>}
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                  <div className="rounded-[6px] border border-edge bg-surface/50 p-3.5">
                    <span className="text-faint font-mono text-[10px] uppercase block">Institution</span>
                    <span className="font-semibold text-hi mt-1 block">{user?.college || 'Institution Connected'}</span>
                  </div>
                  <div className="rounded-[6px] border border-edge bg-surface/50 p-3.5">
                    <span className="text-faint font-mono text-[10px] uppercase block">Department / Programme</span>
                    <span className="font-semibold text-hi mt-1 block">{user?.department || 'â€”'} Â· {user?.course || 'â€”'}</span>
                  </div>
                  <div className="rounded-[6px] border border-edge bg-surface/50 p-3.5">
                    <span className="text-faint font-mono text-[10px] uppercase block">Term & Section</span>
                    <span className="font-semibold text-hi mt-1 block">
                      {activeEnr ? `Semester ${activeEnr.semester_number}` : user?.semester || 'Current Term'} Â· Sec {user?.section || 'â€”'}
                    </span>
                  </div>
                </div>

                {regSubjects.length > 0 && (
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-mid mb-2">
                      Approved Subject Registrations ({regSubjects.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {regSubjects.map((s) => (
                        <Badge key={s.id} tone="purple">{s.subject_name}{s.subject_code ? ` (${s.subject_code})` : ''}</Badge>
                      ))}
                    </div>
                  </div>
                )}

                <p className="text-xs text-mid">
                  Notice a discrepancy in your department, section, or enrolled subjects?{' '}
                  <Link href="/student/support" className="text-accent underline">Submit a Help & Support request</Link> for registrar review. Students cannot self-assign departments or sections.
                </p>
              </>
            )}

            {step === 2 && (
              <>
                <CardHeader
                  icon={<BellRing className="h-5 w-5 text-accent" />}
                  title="Notification & Workspace Preferences"
                  subtitle="Choose how you receive attendance alerts, schedule updates, and leave decisions"
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(
                    [
                      ['email', 'Email notifications for leave & security'],
                      ['push', 'Real-time push alerts for active sessions'],
                      ['in_app', 'In-app Notification Centre feed'],
                      ['shortage_alerts', 'Attendance threshold shortage warnings'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <label key={k} className="flex items-center justify-between rounded-[6px] border border-edge bg-surface/50 p-3.5 cursor-pointer">
                      <span className="text-xs text-hi">{lbl}</span>
                      <input
                        type="checkbox"
                        checked={notifPrefs[k]}
                        onChange={(e) => setNotifPrefs((prev) => ({ ...prev, [k]: e.target.checked }))}
                        className="h-4 w-4 accent-[#8F8BFF]"
                      />
                    </label>
                  ))}
                </div>
                <div className="max-w-xs">
                  <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Preferred Language</label>
                  <select value={language} onChange={(e) => setLanguage(e.target.value)} className="input-bytune w-full text-xs">
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                    <option value="Kannada">Kannada</option>
                    <option value="Tamil">Tamil</option>
                  </select>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <CardHeader
                  icon={<ScanFace className="h-5 w-5 text-accent" />}
                  title="Classroom Attendance Methods"
                  subtitle="Review supported check-in options â€” biometrics are optional when QR check-in is enabled"
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-[6px] border border-edge bg-surface/50 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 font-display text-sm font-semibold text-hi">
                        <QrCode className="h-4 w-4 text-accent" /> Dynamic Classroom QR
                      </span>
                      <Badge tone="success">Always Available</Badge>
                    </div>
                    <p className="text-xs text-mid">Scan the projector rotating QR token or enter the session code from Mark Attendance. No biometric capture required.</p>
                  </div>

                  <div className="rounded-[6px] border border-edge bg-surface/50 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 font-display text-sm font-semibold text-hi">
                        <ScanFace className="h-4 w-4 text-accent" /> Biometric Kiosk / Face Verification
                      </span>
                      <Badge tone={bioStatus?.enrolled ? 'success' : 'neutral'}>
                        {bioStatus?.enrolled ? 'Enrolled' : 'Optional'}
                      </Badge>
                    </div>
                    <p className="text-xs text-mid">Used only with explicit consent for campus kiosk or live session face verification. Raw biometric embeddings are never stored in the browser.</p>
                    <Link href="/student/profile" className="inline-block text-xs text-accent underline">
                      Manage biometric consent in Profile
                    </Link>
                  </div>
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-edge pt-4">
              <Button
                variant="secondary"
                disabled={step === 0}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="min-h-0 h-9 px-4 text-xs"
              >
                Previous Step
              </Button>
              {step < steps.length - 1 ? (
                <Button onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))} className="min-h-0 h-9 px-4 text-xs">
                  Continue <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : (
                <Button loading={finishing} onClick={handleCompleteOnboarding} className="min-h-0 h-9 px-5 text-xs">
                  Save & Enter Student Workspace <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </Card>
        )}
      </MotionPage>
    </DashboardLayout>
  );
}
