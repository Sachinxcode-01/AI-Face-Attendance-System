'use client';

import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, KeyRound, Link2, ShieldCheck, ShieldOff, Unlink } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface LinkedProvider {
  provider: string;
  email: string;
  linked_at: string;
}

export function AccountSecurityCard() {
  const [loading, setLoading] = useState(true);
  const [hasPassword, setHasPassword] = useState(true);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [providers, setProviders] = useState<LinkedProvider[]>([]);

  const [setupSecret, setSetupSecret] = useState('');
  const [setupQrDataUrl, setSetupQrDataUrl] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const [showDisable, setShowDisable] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadProviders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.auth.providers();
      setHasPassword(Boolean(res?.has_password));
      setMfaEnabled(Boolean(res?.mfa_enabled));
      setProviders(Array.isArray(res?.providers) ? res.providers : []);
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to load account security status.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch { }
  };

  const handleStartMfaSetup = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    setRecoveryCodes([]);
    try {
      const res = await api.auth.mfaSetup();
      setSetupSecret(res.secret);
      const qr = await QRCode.toDataURL(res.otpauth_url, { width: 180, margin: 1 });
      setSetupQrDataUrl(qr);
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to start two-factor setup.' });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !verifyCode.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.auth.mfaVerify(verifyCode.trim());
      setMfaEnabled(Boolean(res.mfa_enabled));
      setRecoveryCodes(Array.isArray(res.recovery_codes) ? res.recovery_codes : []);
      setSetupSecret('');
      setSetupQrDataUrl('');
      setVerifyCode('');
      setMsg({ ok: true, text: 'Two-factor authentication is now active. Save your recovery codes securely.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Invalid verification code. Check your authenticator app.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !disableCode.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.auth.mfaDisable({
        code: disableCode.trim(),
        current_password: disablePassword || undefined,
      });
      setMfaEnabled(Boolean(res.mfa_enabled));
      setShowDisable(false);
      setDisableCode('');
      setDisablePassword('');
      setRecoveryCodes([]);
      setMsg({ ok: true, text: res.message || 'Two-factor authentication disabled.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to disable two-factor authentication.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async (provider: 'google' | 'github') => {
    if (unlinking) return;
    setUnlinking(provider);
    setMsg(null);
    try {
      const res = await api.auth.unlinkProvider(provider);
      setMsg({ ok: true, text: res.message || `Unlinked ${provider}.` });
      await loadProviders();
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || `Unable to unlink ${provider}.` });
    } finally {
      setUnlinking(null);
    }
  };

  return (
    <div className="rounded-[18px] border border-white/[0.06] bg-surface p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
        <div>
          <h3 className="font-semibold text-hi text-sm flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent" />
            Two-Factor Authentication &amp; Linked SSO
          </h3>
          <p className="text-[11px] text-faint">
            Protect your account with TOTP authenticator codes and manage linked Google/GitHub sign-in.
          </p>
        </div>
        <Badge tone={mfaEnabled ? 'success' : 'neutral'}>
          {loading ? 'Checking...' : mfaEnabled ? '2FA Enabled' : '2FA Off'}
        </Badge>
      </div>

      {msg && (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={`rounded-xl border px-3 py-2 text-xs font-mono ${
            msg.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          {msg.text}
        </p>
      )}

      {/* TOTP MFA Section */}
      <div className="space-y-3">
        {!mfaEnabled && !setupSecret && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-3.5 text-xs">
            <div className="text-mid">
              Use Google Authenticator, Authy, or 1Password to generate 6-digit login codes.
            </div>
            <Button type="button" variant="secondary" onClick={handleStartMfaSetup} loading={busy} className="text-xs">
              <KeyRound className="h-3.5 w-3.5" /> Enable 2FA
            </Button>
          </div>
        )}

        {setupSecret && (
          <form onSubmit={handleVerifyMfa} className="rounded-xl border border-accent/25 bg-accent/5 p-4 space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              {setupQrDataUrl && (
                <img
                  src={setupQrDataUrl}
                  alt="Scan this QR code in your authenticator app"
                  className="h-36 w-36 rounded-xl bg-white p-1.5 shrink-0"
                />
              )}
              <div className="space-y-2 min-w-0 flex-1">
                <p className="font-semibold text-hi">1. Scan QR code or copy setup secret</p>
                <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-accent">
                  <span className="truncate flex-1">{setupSecret}</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(setupSecret, 'secret')}
                    className="text-mid hover:text-hi shrink-0"
                    title="Copy secret"
                  >
                    {copiedKey === 'secret' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <p className="font-semibold text-hi pt-1">2. Enter 6-digit code to activate</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={8}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    placeholder="123456"
                    className="w-36 rounded-xl border border-[var(--hairline)] bg-[#0c0c12] px-3 py-2 font-mono text-xs text-hi focus:border-accent focus:outline-none"
                  />
                  <Button type="submit" loading={busy} className="text-xs">
                    Verify &amp; Activate
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setSetupSecret('');
                      setSetupQrDataUrl('');
                      setVerifyCode('');
                    }}
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          </form>
        )}

        {recoveryCodes.length > 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-amber-200">One-Time Backup Recovery Codes</span>
              <button
                type="button"
                onClick={() => handleCopy(recoveryCodes.join('\n'), 'codes')}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-200 hover:underline"
              >
                {copiedKey === 'codes' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === 'codes' ? 'Copied' : 'Copy All'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] text-hi">
              {recoveryCodes.map((c) => (
                <div key={c} className="rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-center">
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}

        {mfaEnabled && !showDisable && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-xs">
            <span className="text-emerald-200">Authenticator TOTP protection is active on this account.</span>
            <Button type="button" variant="danger" onClick={() => setShowDisable(true)} className="text-xs">
              <ShieldOff className="h-3.5 w-3.5" /> Disable 2FA
            </Button>
          </div>
        )}

        {mfaEnabled && showDisable && (
          <form onSubmit={handleDisableMfa} className="rounded-xl border border-red-500/25 bg-red-500/5 p-4 space-y-3 text-xs">
            <p className="font-semibold text-red-200">Confirm current authenticator code to disable 2FA</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                inputMode="numeric"
                required
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value)}
                placeholder="6-digit authenticator code"
                className="rounded-xl border border-[var(--hairline)] bg-[#0c0c12] px-3 py-2 font-mono text-xs text-hi focus:border-accent focus:outline-none"
              />
              {hasPassword && (
                <input
                  type="password"
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Current password (optional)"
                  className="rounded-xl border border-[var(--hairline)] bg-[#0c0c12] px-3 py-2 text-xs text-hi focus:border-accent focus:outline-none"
                />
              )}
            </div>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" loading={busy} className="text-xs">
                Confirm Disable
              </Button>
              <Button type="button" variant="ghost" onClick={() => setShowDisable(false)} className="text-xs">
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>

      {/* Linked OAuth Providers */}
      <div className="border-t border-white/[0.06] pt-4 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-hi flex items-center gap-1.5">
            <Link2 className="h-3.5 w-3.5 text-accent" /> Linked SSO Providers
          </span>
          <span className="font-mono text-[10px] text-faint">
            {hasPassword ? 'Password + SSO enabled' : 'SSO-only account'}
          </span>
        </div>

        {providers.length === 0 ? (
          <p className="font-mono text-xs text-faint">No external Google or GitHub SSO providers linked.</p>
        ) : (
          <div className="space-y-2">
            {providers.map((p) => {
              const pName = p.provider.toLowerCase() as 'google' | 'github';
              const cannotUnlink = !hasPassword && providers.length <= 1;
              return (
                <div
                  key={`${p.provider}-${p.email}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-hi capitalize">{p.provider}</p>
                    <p className="font-mono text-[10.5px] text-faint">
                      {p.email} · Linked {p.linked_at ? new Date(p.linked_at).toLocaleDateString() : '—'}
                    </p>
                  </div>
                  {(pName === 'google' || pName === 'github') && (
                    <button
                      type="button"
                      disabled={cannotUnlink || unlinking === pName}
                      onClick={() => handleUnlink(pName)}
                      title={cannotUnlink ? 'Set a password before unlinking your only sign-in method' : `Unlink ${p.provider}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-mid hover:border-red-500/30 hover:text-red-300 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Unlink className="h-3 w-3" />
                      {unlinking === pName ? 'Unlinking...' : 'Unlink'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
