'use client';

import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Modal } from '@/components/ui/Modal';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError, resolveMediaUrl } from '@/lib/api';
import { RotateCw, Maximize2, Printer, RefreshCw, ShieldCheck, CheckCircle2, Download } from 'lucide-react';

export function StudentDigitalIdView() {
  const { user } = useAuth();
  const [flipped, setFlipped] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [verifyState, setVerifyState] = useState<{ checked: boolean; valid?: boolean; msg?: string } | null>(null);

  const { data: card, isLoading, isFetching, error: queryError, refetch } = useQuery({
    queryKey: studentKeys.digitalId(user?.email),
    queryFn: ({ signal }) => api.student.digitalId(signal),
    enabled: Boolean(user?.email),
    staleTime: 60_000,
    select: (res) => res?.data,
  });

  useEffect(() => {
    let active = true;
    if (!card?.verification_token) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(card.verification_token, {
      width: 240,
      margin: 1,
      color: { dark: '#050507', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [card?.verification_token]);

  const handleVerifyOnline = async () => {
    if (!card?.verification_token) return;
    setVerifyState({ checked: true, msg: 'Verifying signed credentialâ€¦' });
    try {
      const res = await api.student.verifyDigitalId(card.verification_token);
      setVerifyState({
        checked: true,
        valid: Boolean(res.valid),
        msg: res.valid ? `Verified online (${res.institution})` : 'Account not currently active.',
      });
    } catch (err) {
      setVerifyState({
        checked: true,
        valid: false,
        msg: err instanceof ApiError ? err.message : 'Verification failed.',
      });
    }
  };

  const handleDownloadQrCard = () => {
    if (!qrDataUrl || !card) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `smartface_id_qr_${card.usn || card.roll_number || 'student'}.png`;
    a.click();
  };

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load Digital Student ID.') : '';
  const photoUrl = resolveMediaUrl(card?.avatar_url || user?.avatar || '');

  const renderCardBody = (compactFullscreen = false) => {
    if (!card) return null;
    return (
      <div className={`mx-auto w-full ${compactFullscreen ? 'max-w-lg' : 'max-w-md'} rounded-[26px] border border-white/15 bg-gradient-to-br from-[#161622] via-[#101016] to-[#0b0b10] p-6 shadow-2xl`}>
        {!flipped ? (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-accent">SmartFace Campus ID</p>
                <h2 className="mt-1 font-display text-lg font-bold text-hi">{card.college || 'SmartFace Institution'}</h2>
              </div>
              <Badge tone={card.status === 'active' ? 'success' : 'warning'}>{card.status || 'active'}</Badge>
            </div>

            <div className="flex items-center gap-4">
              <Avatar name={card.full_name} src={photoUrl} size="lg" />
              <div className="min-w-0">
                <p className="font-display text-lg font-bold text-hi truncate">{card.full_name}</p>
                <p className="font-mono text-xs text-accent">{card.usn || card.roll_number || card.id}</p>
                <p className="text-xs text-mid mt-0.5">{card.course || 'Student'} Â· {card.department || 'Academic Dept'}</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-[8px] border border-edge bg-base/60 p-3.5 text-xs">
              <div>
                <span className="font-mono text-[9px] uppercase text-faint block">Semester</span>
                <span className="font-semibold text-hi">{card.semester || 'â€”'}</span>
              </div>
              <div>
                <span className="font-mono text-[9px] uppercase text-faint block">Section</span>
                <span className="font-semibold text-hi">{card.section || 'â€”'}</span>
              </div>
              <div>
                <span className="font-mono text-[9px] uppercase text-faint block">Academic Year</span>
                <span className="font-semibold text-hi">{card.academic_year || 'â€”'}</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-mid border-t border-edge pt-3">
              <span className="flex items-center gap-1 text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" /> Signed Digital Credential
              </span>
              <span>Issued {card.issued_at ? new Date(card.issued_at).toLocaleDateString() : 'â€”'}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-center">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-widest text-accent">Opaque Verification Code</span>
              <Badge tone="info">Short-Lived Token</Badge>
            </div>

            {qrDataUrl ? (
              <div className="mx-auto inline-block rounded-[8px] bg-white p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt="Signed Digital Student ID verification QR code" className="h-44 w-44" />
              </div>
            ) : (
              <p className="text-xs text-mid py-8">Generating signed QR codeâ€¦</p>
            )}

            <p className="text-[11px] text-mid leading-relaxed">
              This QR encodes only a server-signed opaque token â€” zero personal email, phone, or biometric data is embedded in the QR payload. Online verification requires an active institutional status check.
            </p>
            <p className="font-mono text-[10px] text-faint">
              Valid until: {card.verification_expires_at ? new Date(card.verification_expires_at).toLocaleString() : 'â€”'}
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Student Services Â· Identity"
          title="Digital Student ID"
          subtitle="Institution-issued campus identification with short-lived server-signed online verification."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => setFlipped((f) => !f)} className="min-h-0 h-9 px-3.5 text-xs">
                <RotateCw className="h-3.5 w-3.5" /> {flipped ? 'Show Front' : 'Show QR Back'}
              </Button>
              <Button variant="secondary" onClick={() => setFullscreen(true)} className="min-h-0 h-9 px-3.5 text-xs">
                <Maximize2 className="h-3.5 w-3.5" /> Full Screen
              </Button>
              <Button variant="secondary" onClick={() => window.print()} className="min-h-0 h-9 px-3.5 text-xs">
                <Printer className="h-3.5 w-3.5" /> Print
              </Button>
            </div>
          }
        />

        {isLoading ? (
          <SkeletonCard />
        ) : error ? (
          <Card className="border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </Card>
        ) : (
          <div className="space-y-6">
            {renderCardBody(false)}

            <Card className="mx-auto max-w-md p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" loading={isFetching} onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh Code
                </Button>
                <Button variant="secondary" onClick={handleVerifyOnline} className="min-h-0 h-8 px-3 text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Verify Online
                </Button>
                {qrDataUrl && (
                  <Button variant="secondary" onClick={handleDownloadQrCard} className="min-h-0 h-8 px-3 text-xs">
                    <Download className="h-3.5 w-3.5" /> Save QR PNG
                  </Button>
                )}
              </div>
              {verifyState?.checked && (
                <p className={`text-xs w-full ${verifyState.valid ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {verifyState.msg}
                </p>
              )}
            </Card>
          </div>
        )}

        <Modal open={fullscreen} onClose={() => setFullscreen(false)} title="Full-Screen Campus ID" wide>
          <div className="py-2 space-y-4">
            {renderCardBody(true)}
            <div className="flex justify-center gap-2">
              <Button variant="secondary" onClick={() => setFlipped((f) => !f)} className="min-h-0 h-9 px-4 text-xs">
                <RotateCw className="h-3.5 w-3.5" /> Flip Card
              </Button>
            </div>
          </div>
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}
