'use client';

import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, KeyRound, Link2, MailCheck, ShieldCheck, ShieldOff, Unlink } from 'lucide-react';
import { api } from '@/lib/api';
import { API_BASE_URL } from '@/lib/constants';
import { useAuth } from '@/contexts/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { OAUTH_PROVIDER_META, OAuthProviderIcon, OAuthProviderId } from '@/components/auth/OAuthProviderIcons';

interface LinkedProvider {
  provider: string;
  email: string;
  linked_at: string;
}

const SUPPORTED_PROVIDERS: OAuthProviderId[] = ['google', 'github', 'linkedin'];

const LINK_ERROR_MESSAGES: Record<string, string> = {
  oauth_cancelled: 'Linking was cancelled at the identity provider.',
  invalid_oauth_state: 'Security check failed or link session expired. Please try again.',
  oauth_unconfigured: 'This provider is not configured on the server yet.',
  unverified_email: 'Your provider account does not have a verified email address.',
  provider_already_linked: 'This external account is already linked to a different SmartFace user.',
  account_inactive: 'Your account is inactive or suspended.',
  oauth_failed: 'Unable to link provider. Please try again.',
};

export function AccountSecurityCard() {
  const { user } = useAuth();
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

  const [linkingProvider, setLinkingProvider] = useState<OAuthProviderId | null>(null);
  const [linkAuthValue, setLinkAuthValue] = useState('');
  const [linkOtpSent, setLinkOtpSent] = useState(false);
  const [sendingLinkOtp, setSendingLinkOtp] = useState(false);
  const [startingLink, setStartingLink] = useState(false);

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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const linked = params.get('linked')?.toLowerCase() as OAuthProviderId | undefined;
    const linkError = params.get('link_error');
    const errorProvider = params.get('provider')?.toLowerCase() as OAuthProviderId | undefined;

    if (!linked && !linkError) return;

    if (linked && OAUTH_PROVIDER_META[linked]) {
      setMsg({ ok: true, text: `${OAUTH_PROVIDER_META[linked].label} account linked successfully.` });
      loadProviders();
    } else if (linkError) {
      const pLabel = errorProvider && OAUTH_PROVIDER_META[errorProvider] ? `${OAUTH_PROVIDER_META[errorProvider].label}: ` : '';
      setMsg({ ok: false, text: `${pLabel}${LINK_ERROR_MESSAGES[linkError] || 'Unable to link external provider.'}` });
    }

    params.delete('linked');
    params.delete('link_error');
    params.delete('provider');
    const nextSearch = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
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
      });
      setMfaEnabled(Boolean(res.mfa_enabled));
      setShowDisable(false);
      setDisableCode('');
      setRecoveryCodes([]);
      setMsg({ ok: true, text: res.message || 'Two-factor authentication disabled.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to disable two-factor authentication.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async (provider: OAuthProviderId) => {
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

  const openLinkPrompt = (provider: OAuthProviderId) => {
    setLinkingProvider(provider);
    setLinkAuthValue('');
    setLinkOtpSent(false);
    setMsg(null);
  };

  const handleSendLinkOtp = async () => {
    if (sendingLinkOtp) return;
    setSendingLinkOtp(true);
    setMsg(null);
    try {
      let targetEmail = user?.email || '';
      if (!targetEmail) {
        const profile = await api.auth.profile();
        targetEmail = profile?.email || '';
      }
      if (!targetEmail) throw new Error('Unable to determine your account email.');
      await api.auth.requestOtp(targetEmail);
      setLinkOtpSent(true);
      setMsg({ ok: true, text: `Verification code sent to ${targetEmail}.` });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to send verification code.' });
    } finally {
      setSendingLinkOtp(false);
    }
  };

  const handleStartProviderLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkingProvider || startingLink || !linkAuthValue.trim()) return;
    setStartingLink(true);
    setMsg(null);
    try {
      const cleanParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
      cleanParams.delete('linked');
      cleanParams.delete('link_error');
      cleanParams.delete('provider');
      const qs = cleanParams.toString();
      const returnTo = typeof window !== 'undefined' ? `${window.location.pathname}${qs ? `?${qs}` : ''}` : '/';
      const origin = typeof window !== 'undefined' ? window.location.origin : '';

      const payload = mfaEnabled
        ? { mfa_code: linkAuthValue.trim() }
        : hasPassword
          ? { current_password: linkAuthValue }
          : { otp_code: linkAuthValue.trim() };

      const res = await api.auth.initProviderLink(linkingProvider, {
        ...payload,
        return_to: returnTo,
        redirect_origin: origin,
      });
      if (!res?.link_intent) {
        throw new Error('Unable to start provider linking.');
      }
      const target = `${API_BASE_URL}/auth/${linkingProvider}?link_intent=${encodeURIComponent(res.link_intent)}&redirect_origin=${encodeURIComponent(origin)}`;
      window.location.assign(target);
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || `Unable to link ${OAUTH_PROVIDER_META[linkingProvider].label}.` });
      setStartingLink(false);
    }
  };

  const linkedByProvider = new Map(providers.map((p) => [p.provider.toLowerCase(), p]));

  return (
    <div className="rounded-[8px] border border-white/[0.08] bg-surface p-5 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.18)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
        <div>
          <h3 className="font-semibold text-hi text-sm flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent" />
            Two-Factor Authentication &amp; Linked SSO
          </h3>
          <p className="text-[11px] text-faint">
            Protect your account with TOTP authenticator codes and manage linked Google, GitHub, or LinkedIn sign-in.
          </p>
        </div>
        <Badge tone={mfaEnabled ? 'success' : 'neutral'}>
          {loading ? 'Checking...' : mfaEnabled ? '2FA Enabled' : '2FA Off'}
        </Badge>
      </div>

      {msg && (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={`rounded-[6px] border px-3 py-2 text-xs font-mono ${msg.ok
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
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-white/[0.07] bg-white/[0.02] p-3.5 text-xs">
            <div className="text-mid">
              Use Google Authenticator, Authy, or 1Password to generate 6-digit login codes.
            </div>
            <Button type="button" variant="secondary" onClick={handleStartMfaSetup} loading={busy} className="text-xs">
              <KeyRound className="h-3.5 w-3.5" /> Enable 2FA
            </Button>
          </div>
        )}

        {setupSecret && (
          <form onSubmit={handleVerifyMfa} className="rounded-[6px] border border-accent/25 bg-accent/5 p-4 space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              {setupQrDataUrl && (
                <img
                  src={setupQrDataUrl}
                  alt="Scan this QR code in your authenticator app"
                  className="h-36 w-36 rounded-[6px] bg-white p-1.5 shrink-0"
                />
              )}
              <div className="space-y-2 min-w-0 flex-1">
                <p className="font-semibold text-hi">1. Scan QR code or copy setup secret</p>
                <div className="flex items-center gap-2 rounded-[6px] border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-accent">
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
                    className="w-full sm:w-36 rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 py-2 font-mono text-base sm:text-xs text-hi focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/40"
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
          <div className="rounded-[6px] border border-amber-500/30 bg-amber-500/10 p-4 space-y-2 text-xs">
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
                <div key={c} className="rounded-[4px] border border-white/10 bg-black/40 px-2 py-1 text-center">
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}

        {mfaEnabled && !showDisable && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-xs">
            <span className="text-emerald-200">Authenticator TOTP protection is active on this account.</span>
            <Button type="button" variant="danger" onClick={() => setShowDisable(true)} className="text-xs">
              <ShieldOff className="h-3.5 w-3.5" /> Disable 2FA
            </Button>
          </div>
        )}

        {mfaEnabled && showDisable && (
          <form onSubmit={handleDisableMfa} className="rounded-[6px] border border-red-500/25 bg-red-500/5 p-4 space-y-3 text-xs">
            <p className="font-semibold text-red-200">Confirm current 6-digit authenticator code to disable 2FA</p>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value)}
                placeholder="6-digit authenticator code"
                className="w-full sm:w-56 rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 py-2 font-mono text-base sm:text-xs text-hi focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/40"
              />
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
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-hi flex items-center gap-1.5">
            <Link2 className="h-3.5 w-3.5 text-accent" /> Linked SSO Providers
          </span>
          <span className="font-mono text-[10px] text-faint">
            {hasPassword ? 'Password + SSO enabled' : 'SSO-only account'}
          </span>
        </div>

        <div className="space-y-2">
          {SUPPORTED_PROVIDERS.map((pId) => {
            const linked = linkedByProvider.get(pId);
            const label = OAUTH_PROVIDER_META[pId].label;
            const cannotUnlink = !hasPassword && providers.length <= 1;

            return (
              <div
                key={pId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <OAuthProviderIcon provider={pId} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-hi">{label}</p>
                      {linked && <Badge tone="success">Linked</Badge>}
                    </div>
                    <p className="font-mono text-[10.5px] text-faint break-all">
                      {linked
                        ? `${linked.email} · Linked ${linked.linked_at ? new Date(linked.linked_at).toLocaleDateString() : '—'}`
                        : `Not linked · Connect ${label} for one-click sign-in`}
                    </p>
                  </div>
                </div>

                {linked ? (
                  <button
                    type="button"
                    disabled={cannotUnlink || unlinking === pId}
                    onClick={() => handleUnlink(pId)}
                    title={cannotUnlink ? 'Set a password before unlinking your only sign-in method' : `Unlink ${label}`}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-mid hover:border-red-500/30 hover:text-red-300 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Unlink className="h-3 w-3" />
                    {unlinking === pId ? 'Unlinking...' : 'Unlink'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={loading || startingLink}
                    onClick={() => openLinkPrompt(pId)}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-medium text-accent hover:bg-accent/20 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Link2 className="h-3 w-3" />
                    Link {label}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {linkingProvider && (
          <form onSubmit={handleStartProviderLink} className="rounded-[6px] border border-accent/25 bg-accent/5 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-hi">
                {mfaEnabled
                  ? `Confirm your 6-digit 2FA code to link ${OAUTH_PROVIDER_META[linkingProvider].label}`
                  : hasPassword
                    ? `Confirm your current password to link ${OAUTH_PROVIDER_META[linkingProvider].label}`
                    : `Verify via email code to link ${OAUTH_PROVIDER_META[linkingProvider].label}`}
              </p>
              {!mfaEnabled && !hasPassword && (
                <button
                  type="button"
                  onClick={handleSendLinkOtp}
                  disabled={sendingLinkOtp || startingLink}
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-accent hover:underline cursor-pointer disabled:opacity-50"
                >
                  <MailCheck className="h-3 w-3" />
                  {sendingLinkOtp ? 'Sending...' : linkOtpSent ? 'Resend code' : 'Send code'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type={!mfaEnabled && hasPassword ? 'password' : 'text'}
                inputMode={mfaEnabled || !hasPassword ? 'numeric' : undefined}
                maxLength={mfaEnabled || !hasPassword ? 6 : 128}
                required
                value={linkAuthValue}
                onChange={(e) => setLinkAuthValue(e.target.value)}
                placeholder={
                  mfaEnabled
                    ? '6-digit authenticator code'
                    : hasPassword
                      ? 'Current account password'
                      : '6-digit email verification code'
                }
                className="w-full sm:w-64 rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 py-2 font-mono text-base sm:text-xs text-hi focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/40"
              />
              <Button type="submit" loading={startingLink} className="text-xs">
                Continue to {OAUTH_PROVIDER_META[linkingProvider].label}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setLinkingProvider(null);
                  setLinkAuthValue('');
                }}
                className="text-xs"
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
