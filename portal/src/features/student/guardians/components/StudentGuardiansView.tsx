'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { UsersRound, UserPlus, CheckCircle2, XCircle, ShieldAlert, Copy, RefreshCw } from 'lucide-react';

export function StudentGuardiansView() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const [guardianEmail, setGuardianEmail] = useState('');
  const [relType, setRelType] = useState<'father' | 'mother' | 'legal_guardian' | 'authorized_guardian'>('legal_guardian');
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState<{ code: string; expires_at: string } | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const { data: relationships = [], isLoading, error: queryError, refetch } = useQuery({
    queryKey: studentKeys.guardians(user?.email),
    queryFn: ({ signal }) => api.student.guardians.list(signal),
    enabled: Boolean(user?.email),
    staleTime: 25_000,
    select: (res) => res?.data?.relationships || [],
  });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: studentKeys.guardians(user?.email) });
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    setFeedback(null);
    try {
      const res = await api.student.guardians.invite({
        intended_parent_email: guardianEmail.trim() || undefined,
        relationship_type: relType,
      });
      setInviteResult(res.data);
      setGuardianEmail('');
      await refresh();
      setFeedback({ ok: true, msg: 'One-time guardian invite code generated (valid for 72 hours).' });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to generate invitation.' });
    } finally {
      setInviting(false);
    }
  };

  const handleApprove = async (id: string) => {
    try {
      await api.student.guardians.approve(id);
      await refresh();
      setFeedback({ ok: true, msg: 'Guardian link approved and active.' });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Approval failed.' });
    }
  };

  const handleReject = async (id: string) => {
    try {
      await api.student.guardians.reject(id);
      await refresh();
      setFeedback({ ok: true, msg: 'Guardian request rejected.' });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Action failed.' });
    }
  };

  const handleTogglePermission = async (rel: any, key: string, value: boolean) => {
    try {
      await api.student.guardians.updatePermissions(rel.id, { ...(rel.permissions || {}), [key]: value });
      await refresh();
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Failed to update guardian permissions.' });
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await api.student.guardians.revoke(id, 'Revoked by student from Guardian Management');
      await refresh();
      setFeedback({ ok: true, msg: 'Guardian access revoked across Parent Portal, reports, and live feeds.' });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Failed to revoke guardian access.' });
    }
  };

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load guardian relationships.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Student Services Â· Privacy & Consent"
          title="Guardian Relationship Management"
          subtitle="Review guardian linking requests, configure granular portal permissions, and revoke access at any time."
        />

        {feedback && (
          <Card className={`mb-5 p-4 text-xs ${feedback.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300'}`}>
            {feedback.msg}
          </Card>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-4 p-6 space-y-4">
            <CardHeader
              icon={<UserPlus className="h-5 w-5 text-accent" />}
              title="Invite Verified Guardian"
              subtitle="Knowing your registration number never grants automatic access â€” explicit verification is mandatory."
            />
            <form onSubmit={handleInvite} className="space-y-3.5">
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Guardian Email (Optional)</label>
                <input
                  type="email"
                  value={guardianEmail}
                  onChange={(e) => setGuardianEmail(e.target.value)}
                  placeholder="guardian@example.com"
                  className="input-bytune w-full text-sm"
                />
              </div>
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Relationship</label>
                <select value={relType} onChange={(e) => setRelType(e.target.value as any)} className="input-bytune w-full text-sm">
                  <option value="father">Father</option>
                  <option value="mother">Mother</option>
                  <option value="legal_guardian">Legal Guardian</option>
                  <option value="authorized_guardian">Authorised Guardian</option>
                </select>
              </div>
              <Button type="submit" loading={inviting} className="w-full py-2.5 text-xs">
                Generate Invite Code
              </Button>
            </form>

            {inviteResult && (
              <div className="rounded-[6px] border border-accent/30 bg-accent/10 p-4 space-y-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-accent block">One-Time Invitation Code</span>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-sm font-bold text-hi">{inviteResult.code}</code>
                  <Button
                    variant="secondary"
                    onClick={() => navigator.clipboard?.writeText(inviteResult.code)}
                    className="min-h-0 h-7 px-2.5 text-[11px]"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </Button>
                </div>
                <p className="text-[10.5px] text-mid">
                  Expires {new Date(inviteResult.expires_at).toLocaleString()}
                </p>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-8 p-6">
            <CardHeader title="Linked & Pending Guardians" subtitle="Permission changes and revocations immediately propagate to Parent Portal access" />
            {isLoading ? (
              <SkeletonCard />
            ) : error ? (
              <div className="text-xs text-red-300 flex items-center justify-between">
                <span>{error}</span>
                <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </Button>
              </div>
            ) : relationships.length === 0 ? (
              <EmptyState
                icon={<UsersRound className="h-6 w-6" />}
                title="No guardian relationships established"
                body="Generate a one-time verified invite code when you wish to share attendance visibility with a parent or guardian."
              />
            ) : (
              <div className="space-y-4">
                {relationships.map((rel: any) => {
                  const isPending = rel.status === 'pending_approval' || rel.status === 'invited';
                  const isActive = rel.status === 'active';
                  return (
                    <div key={rel.id} className="rounded-[8px] border border-edge bg-surface/50 p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-sm font-semibold text-hi">{rel.parent_name}</span>
                            <Badge tone={statusTone(rel.status)}>{rel.status}</Badge>
                            <Badge tone="neutral">{rel.relationship_type?.replace(/_/g, ' ')}</Badge>
                          </div>
                          <p className="font-mono text-[11px] text-mid mt-0.5">{rel.parent_email}</p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {isPending && (
                            <>
                              <Button onClick={() => handleApprove(rel.id)} className="min-h-0 h-8 px-3 text-xs">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </Button>
                              <Button variant="danger" onClick={() => handleReject(rel.id)} className="min-h-0 h-8 px-3 text-xs">
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </Button>
                            </>
                          )}
                          {isActive && (
                            <Button variant="danger" onClick={() => handleRevoke(rel.id)} className="min-h-0 h-8 px-3 text-xs">
                              <ShieldAlert className="h-3.5 w-3.5" /> Revoke Access
                            </Button>
                          )}
                        </div>
                      </div>

                      {isActive && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-2 border-t border-edge">
                          {(
                            [
                              ['view_attendance', 'View Attendance'],
                              ['view_timetable', 'View Timetable'],
                              ['view_leave', 'View Leave History'],
                              ['view_announcements', 'View Announcements'],
                              ['download_reports', 'Download Reports'],
                            ] as const
                          ).map(([pk, lbl]) => (
                            <label key={pk} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-white/[0.02] px-3 py-1.5 text-[11px] cursor-pointer">
                              <span className="text-mid">{lbl}</span>
                              <input
                                type="checkbox"
                                checked={rel.permissions?.[pk] !== false}
                                onChange={(e) => handleTogglePermission(rel, pk, e.target.checked)}
                                className="h-3.5 w-3.5 accent-[#8F8BFF]"
                              />
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </MotionPage>
    </DashboardLayout>
  );
}
