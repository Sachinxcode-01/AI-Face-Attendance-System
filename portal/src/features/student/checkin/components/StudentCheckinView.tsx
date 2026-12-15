'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { MotionPage } from '@/lib/motion';
import {
  ScanFace,
  QrCode,
  CheckCircle2,
  Video,
  AlertTriangle,
  RefreshCw,
  CameraOff,
  ShieldCheck,
  Flashlight,
  Camera,
  Clock,
  Info,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import {
  useActiveSessionQuery,
  useBiometricStatusQuery,
  useEnrollBiometricMutation,
  useMarkQrAttendanceMutation,
  useMarkFaceAttendanceMutation,
} from '../checkin.queries';

type CameraStatus = 'initializing' | 'ready' | 'denied' | 'unavailable';

function formatCountdown(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function StudentCheckinView() {
  const { user } = useAuth();
  const [mode, setMode] = useState<'face' | 'qr'>('qr');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('initializing');
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [qrCameraActive, setQrCameraActive] = useState(false);
  const [barcodeSupported, setBarcodeSupported] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [submittedSessions, setSubmittedSessions] = useState<Set<string>>(new Set());
  const [countdown, setCountdown] = useState<number | null>(null);
  const [result, setResult] = useState<null | {
    ok: boolean;
    title?: string;
    text: string;
    receiptId?: string;
    timestamp?: string;
    method?: string;
  }>(null);
  const [token, setToken] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const { data: activeSession, isFetching: sessionLoading, refetch: refetchSession } = useActiveSessionQuery(user?.email);
  const { data: bioStatusData } = useBiometricStatusQuery(user?.email);
  const enrollBiometric = useEnrollBiometricMutation(user?.email);
  const markQr = useMarkQrAttendanceMutation(user?.email);
  const markFace = useMarkFaceAttendanceMutation(user?.email);

  const sessionsList: any[] = Array.isArray(activeSession?.sessions) && activeSession.sessions.length > 0
    ? activeSession.sessions
    : activeSession?.is_active && activeSession.session_id
      ? [activeSession]
      : [];

  useEffect(() => {
    if (sessionsList.length > 0 && !sessionsList.some((s) => s.session_id === selectedSessionId)) {
      setSelectedSessionId(sessionsList[0].session_id);
    }
  }, [sessionsList, selectedSessionId]);

  const currentSession = sessionsList.find((s) => s.session_id === selectedSessionId) || sessionsList[0] || null;
  const bioStatus = bioStatusData
    ? { enrolled: Boolean(bioStatusData.enrolled), consent_given: Boolean(bioStatusData.consent_given) }
    : null;
  const scanning = markQr.isPending || markFace.isPending;

  useEffect(() => {
    if (typeof currentSession?.remaining_seconds === 'number') {
      setCountdown(currentSession.remaining_seconds);
    } else {
      setCountdown(null);
    }
  }, [currentSession?.session_id, currentSession?.remaining_seconds]);

  useEffect(() => {
    if (countdown === null || countdown <= 0) return;
    const id = window.setInterval(() => {
      setCountdown((c) => (c !== null && c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [countdown !== null && countdown > 0]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const refreshCameraList = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameras(devices.filter((d) => d.kind === 'videoinput'));
    } catch { }
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('unavailable');
      return;
    }
    setCameraStatus('initializing');
    try {
      const videoConstraint: MediaTrackConstraints = selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId }, width: 640, height: 480 }
        : { width: 640, height: 480, facingMode: mode === 'qr' ? 'environment' : 'user' };
      const s = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
      streamRef.current = s;
      if (videoRef.current) {
        videoRef.current.srcObject = s;
      }
      const track = s.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        const caps: any = track.getCapabilities();
        setTorchSupported(Boolean(caps?.torch));
      }
      setCameraStatus('ready');
      refreshCameraList();
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setCameraStatus('denied');
      } else {
        setCameraStatus('unavailable');
      }
    }
  }, [mode, selectedDeviceId, stopCamera, refreshCameraList]);

  useEffect(() => {
    setBarcodeSupported(typeof window !== 'undefined' && 'BarcodeDetector' in window);
  }, []);

  useEffect(() => {
    if (mode === 'face' || qrCameraActive) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [mode, qrCameraActive, startCamera, stopCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  useEffect(() => {
    if (mode !== 'qr' || !qrCameraActive || cameraStatus !== 'ready' || !barcodeSupported) return;
    let cancelled = false;
    let timerId: number | null = null;
    const Detector = (window as any).BarcodeDetector;
    const detector = new Detector({ formats: ['qr_code'] });

    const tick = async () => {
      if (cancelled) return;
      try {
        if (videoRef.current && videoRef.current.readyState >= 2) {
          const codes = await detector.detect(videoRef.current);
          if (codes && codes.length > 0 && codes[0].rawValue) {
            const scanned = String(codes[0].rawValue).trim();
            if (scanned) {
              setToken(scanned);
              setQrCameraActive(false);
              return;
            }
          }
        }
      } catch { }
      if (!cancelled) {
        timerId = window.setTimeout(tick, 350);
      }
    };
    tick();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [mode, qrCameraActive, cameraStatus, barcodeSupported]);

  const captureFrameBlob = (): Promise<Blob | null> => {
    return new Promise((resolve) => {
      if (!videoRef.current || cameraStatus !== 'ready') return resolve(null);
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth || 640;
      canvas.height = videoRef.current.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.9);
    });
  };

  const handleEnrollBiometric = async () => {
    if (!consentChecked) {
      setResult({ ok: false, title: 'Consent Required', text: 'Confirm explicit biometric consent before enrolling your face template.' });
      return;
    }
    const blob = await captureFrameBlob();
    if (!blob) {
      setResult({ ok: false, title: 'Camera Unavailable', text: 'Allow camera permissions and align your face in even lighting.' });
      return;
    }
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('image', blob, 'enroll_face.jpg');
      fd.append('consent_given', 'true');
      await enrollBiometric.mutateAsync(fd);
      setResult({
        ok: true,
        title: 'Biometric Template Enrolled',
        text: 'Your encrypted 512-dimensional face template was stored securely. Raw embeddings are never exposed.',
      });
    } catch (err: unknown) {
      setResult({
        ok: false,
        title: 'Enrollment Failed',
        text: err instanceof ApiError ? err.message : 'Unable to enroll face template. Ensure clear lighting and a single face.',
      });
    }
  };

  const runCheckIn = async () => {
    setResult(null);
    try {
      const refreshed = await refetchSession();
      const refreshedList: any[] = Array.isArray(refreshed.data?.sessions) && refreshed.data.sessions.length > 0
        ? refreshed.data.sessions
        : refreshed.data?.is_active && refreshed.data.session_id
          ? [refreshed.data]
          : [];
      const active = refreshedList.find((s) => s.session_id === selectedSessionId) || refreshedList[0] || currentSession;

      if (!active?.session_id) {
        setResult({
          ok: false,
          title: 'No Active Eligible Session',
          text: 'There is no active attendance session for your institution right now. Ask your instructor to launch the session or use teacher-assisted verification.',
        });
        return;
      }

      if (submittedSessions.has(active.session_id)) {
        setResult({
          ok: false,
          title: 'Already Submitted in This Session',
          text: 'Your attendance for this session has already been confirmed in this workspace.',
        });
        return;
      }

      if (mode === 'qr') {
        const trimmedToken = token.trim();
        if (!trimmedToken) {
          setResult({
            ok: false,
            title: 'QR Token Required',
            text: 'Scan the projector QR code with your camera or enter the rotating token manually.',
          });
          return;
        }

        let lat: number | undefined;
        let lng: number | undefined;
        if (active.geofence_enabled && typeof navigator !== 'undefined' && navigator.geolocation) {
          try {
            const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
              navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000 })
            );
            lat = pos.coords.latitude;
            lng = pos.coords.longitude;
          } catch { }
        }

        const res = await markQr.mutateAsync({ sessionId: active.session_id, qrCode: trimmedToken, lat, lng });
        setSubmittedSessions((prev) => new Set(prev).add(active.session_id));
        setResult({
          ok: true,
          title: 'Check-In Confirmed',
          text: `Server validated your QR token and persisted attendance for ${res?.subject || active.subject}.`,
          receiptId: res?.receipt_id || res?.attendance_id,
          timestamp: res?.timestamp,
          method: 'QR Verification',
        });
        setToken('');
      } else {
        const blob = await captureFrameBlob();
        if (!blob) {
          setResult({
            ok: false,
            title: cameraStatus === 'denied' ? 'Camera Permission Denied' : 'Camera Unavailable',
            text: 'Webcam feed unavailable. Enable camera permissions, retry camera, or switch to QR Mode.',
          });
          return;
        }

        const formData = new FormData();
        formData.append('session_id', active.session_id);
        formData.append('image', blob, 'face_capture.jpg');

        const res = await markFace.mutateAsync(formData);
        setSubmittedSessions((prev) => new Set(prev).add(active.session_id));
        setResult({
          ok: true,
          title: 'Biometric Check-In Confirmed',
          text: `Identity verified by server for ${res?.subject || active.subject}.${typeof res?.confidence === 'number' ? ` Confidence: ${(res.confidence * 100).toFixed(1)}%.` : ''}`,
          receiptId: res?.receipt_id || res?.attendance_id,
          timestamp: res?.timestamp,
          method: 'ArcFace Biometric',
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Verification failed. Please check with your instructor.';
      const status = err instanceof ApiError ? err.status : 0;
      const title =
        status === 409 ? 'Attendance Already Registered'
          : status === 429 ? 'Rate Limit Reached'
            : status === 503 || status === 504 ? 'Verification Service Unavailable'
              : 'Verification Failed';
      setResult({ ok: false, title, text: msg });
    }
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Check-In Centre"
          title="Mark Attendance"
          subtitle="Select an active eligible session and verify via Dynamic QR or existing ArcFace biometric check-in."
          actions={
            <Button variant="secondary" onClick={() => refetchSession()} loading={sessionLoading} className="h-9 px-3.5 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Sessions
            </Button>
          }
        />

        <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Eligible Active Session</p>
                {sessionsList.length > 1 ? (
                  <select
                    value={currentSession?.session_id || ''}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    className="mt-1.5 w-full rounded-[6px] border border-white/10 bg-surface px-3 py-2 text-xs font-semibold text-hi focus:border-accent focus:outline-none"
                    aria-label="Select active attendance session"
                  >
                    {sessionsList.map((s) => (
                      <option key={s.session_id} value={s.session_id}>
                        {s.subject} {s.room ? `Â· ${s.room}` : ''} {s.section ? `(Sec ${s.section})` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="mt-1 text-sm font-semibold text-hi truncate">
                    {sessionLoading && !currentSession
                      ? 'Checking active classroom sessionsâ€¦'
                      : currentSession
                        ? `${currentSession.subject}${currentSession.room ? ` Â· ${currentSession.room}` : ''}`
                        : 'No active eligible attendance session'}
                  </p>
                )}
                {currentSession && (
                  <p className="mt-1 font-mono text-[11px] text-mid">
                    Instructor: {currentSession.teacher_id || 'Faculty'}
                    {currentSession.geofence_enabled ? ' Â· Geofence Enabled' : ''}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {countdown !== null && (
                  <Badge tone={countdown < 120 ? 'warning' : 'info'}>
                    <Clock className="h-3 w-3" /> {formatCountdown(countdown)} left
                  </Badge>
                )}
                <Badge tone={currentSession ? 'success' : 'neutral'} pulse={Boolean(currentSession)}>
                  {currentSession ? 'Session Live' : 'Idle'}
                </Badge>
              </div>
            </div>
          </Card>

          <Card className="p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Biometric Status</p>
              <p className="mt-1 text-sm font-semibold text-hi truncate">
                {bioStatus === null ? 'Checkingâ€¦' : bioStatus.enrolled ? 'Template Enrolled' : 'Not Enrolled'}
              </p>
              <p className="mt-0.5 font-mono text-[10.5px] text-faint">
                {bioStatus?.enrolled ? '512-D encrypted match ready' : 'QR check-in available'}
              </p>
            </div>
            <Badge tone={bioStatus?.enrolled ? 'success' : 'warning'}>
              {bioStatus?.enrolled ? 'Ready' : 'Optional'}
            </Badge>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader
              icon={mode === 'qr' ? <QrCode className="h-5 w-5 text-accent" /> : <ScanFace className="h-5 w-5 text-accent" />}
              title={mode === 'qr' ? 'Dynamic QR Scanner' : 'Biometric Face Check-In'}
              subtitle={mode === 'qr' ? 'Scan projector QR code or enter the rotating token' : 'Align your face in even lighting for server verification'}
              right={
                <div className="flex gap-1.5 rounded-[8px] bg-white/[0.03] p-1 border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => { setMode('qr'); setResult(null); }}
                    className={`chip-bytune min-h-0 h-7 px-3 text-[11px] ${mode === 'qr' ? 'chip-bytune-active' : ''}`}
                  >
                    <QrCode className="h-3 w-3" /> QR
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMode('face'); setQrCameraActive(false); setResult(null); }}
                    className={`chip-bytune min-h-0 h-7 px-3 text-[11px] ${mode === 'face' ? 'chip-bytune-active' : ''}`}
                  >
                    <Video className="h-3 w-3" /> Face
                  </button>
                </div>
              }
            />

            {mode === 'face' || qrCameraActive ? (
              <div className="space-y-3">
                <div className="relative mx-auto aspect-[4/3] w-full max-w-sm overflow-hidden rounded-[8px] border border-white/[0.1] bg-black">
                  {cameraStatus === 'ready' || cameraStatus === 'initializing' ? (
                    <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center text-xs text-mid">
                      <CameraOff className="mb-2 h-8 w-8 text-red-400" />
                      <p className="font-semibold text-hi">
                        {cameraStatus === 'denied' ? 'Camera Permission Denied' : 'Camera Unavailable'}
                      </p>
                      <p className="mt-1 text-[11px] text-faint">
                        Enable camera access in browser settings, retry, or use manual QR token entry.
                      </p>
                      <Button type="button" variant="secondary" onClick={startCamera} className="mt-3 h-8 px-3 text-xs">
                        <RefreshCw className="h-3.5 w-3.5" /> Retry Camera
                      </Button>
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-36 w-36 rounded-[24px] border-2 border-accent/70 bg-accent/5" />
                  </div>
                  <div className="pointer-events-none absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-accent to-transparent animate-scan" />
                  <div className="absolute bottom-3 left-3 rounded-[6px] border border-white/10 bg-[#050507]/90 px-3 py-1 font-mono text-[10px] text-emerald-400">
                    {mode === 'qr' ? 'QR Scanner Active' : cameraStatus === 'ready' ? 'Camera Ready Â· Frontal View' : 'Initializingâ€¦'}
                  </div>
                </div>

                <div className="mx-auto flex max-w-sm flex-wrap items-center gap-2">
                  {cameras.length > 1 && (
                    <div className="flex flex-1 items-center gap-1.5 rounded-[6px] border border-white/10 bg-surface px-2.5 py-1.5">
                      <Camera className="h-3.5 w-3.5 text-accent shrink-0" />
                      <select
                        value={selectedDeviceId}
                        onChange={(e) => setSelectedDeviceId(e.target.value)}
                        className="w-full bg-transparent text-[11px] text-hi focus:outline-none"
                        aria-label="Select camera"
                      >
                        <option value="">Default Camera</option>
                        {cameras.map((c, idx) => (
                          <option key={c.deviceId || idx} value={c.deviceId}>
                            {c.label || `Camera ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {torchSupported && (
                    <Button type="button" variant="secondary" onClick={toggleTorch} className="h-8 px-3 text-[11px]">
                      <Flashlight className="h-3.5 w-3.5" /> {torchOn ? 'Torch Off' : 'Torch On'}
                    </Button>
                  )}
                  {qrCameraActive && (
                    <Button type="button" variant="ghost" onClick={() => setQrCameraActive(false)} className="h-8 px-3 text-[11px]">
                      Stop Scanner
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="mx-auto flex aspect-[4/3] w-full max-w-sm flex-col items-center justify-center rounded-[8px] border border-white/[0.1] bg-white/[0.02] p-6 text-center">
                <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-[8px] bg-accent/15 text-accent border border-accent/30">
                  <QrCode className="h-8 w-8" />
                </div>
                <p className="text-sm font-semibold text-hi">Ready to Scan Classroom QR</p>
                <p className="mt-1 max-w-xs text-xs text-mid">
                  {barcodeSupported
                    ? 'Launch your camera scanner to capture the projector QR, or paste the token manually.'
                    : 'Your browser does not support native BarcodeDetector â€” enter the rotating token manually on the right.'}
                </p>
                {barcodeSupported && (
                  <Button type="button" onClick={() => setQrCameraActive(true)} className="mt-4 h-9 px-4 text-xs">
                    <Camera className="h-3.5 w-3.5" /> Open Camera QR Scanner
                  </Button>
                )}
              </div>
            )}

            <Button onClick={runCheckIn} loading={scanning} disabled={!currentSession} className="mt-5 w-full py-3">
              {scanning ? 'Validating with Serverâ€¦' : mode === 'qr' ? 'Submit QR Verification' : 'Verify Face & Mark Attendance'}
            </Button>

            {mode === 'face' && bioStatus && !bioStatus.enrolled && (
              <div className="mt-4 rounded-[8px] border border-amber-500/25 bg-amber-500/5 p-3.5 text-xs">
                <p className="font-semibold text-amber-300 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4" /> Optional Biometric Enrollment
                </p>
                <label className="mt-2 flex items-start gap-2 text-[11px] text-mid cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>I consent to storing an encrypted 512-D facial embedding for classroom attendance verification.</span>
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleEnrollBiometric}
                  loading={enrollBiometric.isPending}
                  className="mt-2.5 w-full text-xs"
                >
                  Enroll Face Template
                </Button>
              </div>
            )}
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader
                title="QR Token Entry"
                subtitle="Paste or scan the rotating HMAC-SHA256 token displayed by your instructor"
              />
              <div className="space-y-3">
                <input
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value.trim())}
                  placeholder="Paste or scan QR token"
                  aria-label="QR attendance token"
                  className="w-full rounded-[6px] border border-white/10 bg-white/[0.03] px-4 py-3 font-mono text-center text-sm font-bold tracking-wider text-accent placeholder-faint focus:border-accent focus:outline-none"
                />
                <p className="font-mono text-[10.5px] text-faint text-center">
                  Tokens are bound to session epoch, expiry, and student eligibility on the backend.
                </p>
              </div>
            </Card>

            {result && (
              <Card className={result.ok ? 'border-emerald-500/35 bg-emerald-500/[0.04]' : 'border-red-500/35 bg-red-500/[0.04]'}>
                <div className="flex items-start gap-3">
                  {result.ok ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                  )}
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <p className="text-sm font-semibold text-hi">{result.title}</p>
                    <p className="text-xs text-mid">{result.text}</p>
                    {result.receiptId && (
                      <p className="font-mono text-[11px] text-accent break-all">
                        Receipt: {result.receiptId} {result.method ? `Â· ${result.method}` : ''}
                        {result.timestamp ? ` Â· ${new Date(result.timestamp).toLocaleTimeString()}` : ''}
                      </p>
                    )}
                    {result.ok && (
                      <div className="pt-1 flex flex-wrap gap-2">
                        <Link href="/student/attendance" className="text-[11px] font-mono text-emerald-300 hover:underline">
                          View in Attendance History â†’
                        </Link>
                        <Link href="/student" className="text-[11px] font-mono text-mid hover:text-hi">
                          Return to Dashboard â†’
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            )}

            <Card>
              <CardHeader icon={<Info className="h-4 w-4 text-accent" />} title="Verification & Privacy Safeguards" />
              <ul className="space-y-2.5 text-xs text-mid">
                <li className="flex gap-2.5 items-start">
                  <Badge className="shrink-0 mt-0.5" tone="purple">01</Badge>
                  <span>Attendance is only confirmed after authoritative backend validation and atomic persistence.</span>
                </li>
                <li className="flex gap-2.5 items-start">
                  <Badge className="shrink-0 mt-0.5" tone="purple">02</Badge>
                  <span>Camera streams stop immediately when switching modes or leaving this page.</span>
                </li>
                <li className="flex gap-2.5 items-start">
                  <Badge className="shrink-0 mt-0.5" tone="purple">03</Badge>
                  <span>
                    Camera or network issue in class? Ask faculty for manual roster verification or submit a{' '}
                    <Link href="/student/corrections" className="text-accent underline">Correction Request</Link>.
                  </span>
                </li>
              </ul>
            </Card>
          </div>
        </div>
      </MotionPage>
    </DashboardLayout>
  );
}
