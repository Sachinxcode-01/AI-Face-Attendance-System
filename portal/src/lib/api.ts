import { getToken, setAuthCookies, getRole, getStoredUser, getWorkspaceId, clearAuth } from './auth';

export const BASE_URL =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_URL) ||
  'http://localhost:8000';

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;
  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('/static/') || url.startsWith('/leave/')) {
    return `${BASE_URL}${url}`;
  }
  return url;
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`${BASE_URL}/auth/token/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.access_token) {
        const role = data.role || getRole() || null;
        const storedUser = getStoredUser();
        const user = storedUser || { id: 'me', name: 'User', email: '', role, avatar: '' };
        const updatedUser = {
          ...user,
          role,
          college_id: data.college_id ?? storedUser?.college_id,
          workspace_id: data.workspace_id ?? storedUser?.workspace_id,
        };
        const activeWs = Array.isArray(data.workspaces)
          ? data.workspaces.find((w: any) => w.id === data.workspace_id) || null
          : null;
        setAuthCookies(data.access_token, role, updatedUser, false, {
          workspacePending: Boolean(data.workspace_pending),
          activeWorkspace: activeWs,
          workspaces: Array.isArray(data.workspaces) ? data.workspaces : undefined,
        });
        return data.access_token as string;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

/**
 * Thin fetch wrapper around the Node/Express gateway API (port 8000).
 * Supports request timeouts, safe retries with backoff for idempotent GETs,
 * Bearer token injection, workspace context enforcement, 401 refresh-token rotation,
 * and clean error reporting.
 */
export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
  _retried = false,
  _attempt = 0
): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const activeWsId = getWorkspaceId();
  if (activeWsId && !path.startsWith('/auth/') && !headers.has('X-Workspace-Id')) {
    headers.set('X-Workspace-Id', activeWsId);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const method = (options.method || 'GET').toUpperCase();
  const isIdempotentGet = method === 'GET';
  const controller = new AbortController();
  const timeoutMs = 15000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      headers,
      credentials: 'include',
      signal: options.signal || controller.signal,
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    if (isIdempotentGet && _attempt < 2 && !(err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted)) {
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, _attempt)));
      return apiFetch<T>(path, options, _retried, _attempt + 1);
    }
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new ApiError(
      isOffline ? 'You appear to be offline. Check your internet connection and retry.' : 'Service unavailable or timed out. Please try again.',
      0
    );
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 401 && !_retried && !path.startsWith('/auth/login') && !path.startsWith('/auth/token/refresh')) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiFetch<T>(path, options, true, _attempt);
    }
    if (typeof window !== 'undefined' && getToken()) {
      clearAuth();
    }
  }

  if (res.status >= 502 && res.status <= 504 && isIdempotentGet && _attempt < 2) {
    await new Promise((r) => setTimeout(r, 400 * Math.pow(2, _attempt)));
    return apiFetch<T>(path, options, _retried, _attempt + 1);
  }

  if (!res.ok) {
    let detail = 'Request failed. Please try again.';
    let code: string | undefined;
    let bodyObj: Record<string, unknown> | undefined;
    try {
      const body = await res.json();
      if (body && typeof body === 'object') {
        bodyObj = body as Record<string, unknown>;
        if (typeof body.code === 'string') code = body.code;
        if (typeof body.detail === 'string') detail = body.detail;
        else if (typeof body.message === 'string') detail = body.message;
      }
    } catch {
      /* keep generic message — never leak raw server errors */
    }
    throw new ApiError(detail, res.status, code, bodyObj);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function apiDownload(path: string, fallbackFilename: string): Promise<void> {
  const token = getToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) {
    let detail = 'Download failed. Please try again.';
    try {
      const body = await res.json();
      if (body?.detail) detail = body.detail;
    } catch { }
    throw new ApiError(detail, res.status);
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^";]+)"?/i);
  const filename = match ? match[1] : fallbackFilename;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const api = {
  auth: {
    login: (email: string, password: string, remember_me = false, turnstileToken?: string, use_last_workspace = false) =>
      apiFetch<any>('/auth/login-password', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          remember_me,
          ...(use_last_workspace ? { use_last_workspace: true } : {}),
          ...(turnstileToken ? { 'cf-turnstile-response': turnstileToken } : {}),
        }),
      }),
    logout: () => apiFetch<{ message: string }>('/auth/logout', { method: 'POST' }),
    logoutAll: () => apiFetch<{ message: string }>('/auth/logout-all', { method: 'POST' }),
    sessions: () => apiFetch<any[]>('/auth/sessions'),
    revokeSession: (id: string) => apiFetch<{ message: string }>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    session: () => apiFetch<{ valid: boolean; workspace_pending?: boolean; requires_workspace_selection?: boolean; account_state?: string; active_workspace?: any; workspaces?: any[]; user: Record<string, unknown> }>('/auth/session'),
    workspaces: () =>
      apiFetch<{
        success: boolean;
        user: { id: string; name: string; email: string; email_verified: boolean; mfa_enabled: boolean };
        workspaces: any[];
        ineligible_memberships?: any[];
        active_workspace: any | null;
        requires_workspace_selection: boolean;
        workspace_pending: boolean;
        account_state: string;
        last_workspace_id: string | null;
      }>('/auth/workspaces'),
    currentWorkspace: () =>
      apiFetch<{
        success: boolean;
        workspace_pending: boolean;
        account_state: string;
        workspace: any | null;
        permissions: string[];
        auth_assurance: string;
        mfa_verified: boolean;
      }>('/auth/workspace/current'),
    selectWorkspace: (workspace_id: string, remember_workspace?: boolean, mfa_code?: string) =>
      apiFetch<any>('/auth/workspaces/select', {
        method: 'POST',
        body: JSON.stringify({
          workspace_id,
          ...(typeof remember_workspace === 'boolean' ? { remember_workspace } : {}),
          ...(mfa_code ? { mfa_code } : {}),
        }),
      }),
    switchWorkspace: (workspace_id: string, remember_workspace?: boolean, mfa_code?: string) =>
      apiFetch<any>('/auth/workspaces/switch', {
        method: 'POST',
        body: JSON.stringify({
          workspace_id,
          ...(typeof remember_workspace === 'boolean' ? { remember_workspace } : {}),
          ...(mfa_code ? { mfa_code } : {}),
        }),
      }),
    mfaStepUp: (data: { mfa_token?: string; target_workspace_id?: string; code: string; remember_workspace?: boolean }) =>
      apiFetch<any>('/auth/mfa/step-up', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    mfaChallenge: (mfa_token: string, code: string) =>
      apiFetch<any>('/auth/mfa/challenge', {
        method: 'POST',
        body: JSON.stringify({ mfa_token, code }),
      }),
    mfaSetup: () =>
      apiFetch<{ success: boolean; secret: string; otpauth_url: string }>('/auth/mfa/setup', {
        method: 'POST',
      }),
    mfaVerify: (code: string) =>
      apiFetch<{ success: boolean; mfa_enabled: boolean; recovery_codes: string[] }>('/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    mfaDisable: (data: { current_password?: string; code?: string }) =>
      apiFetch<{ success: boolean; mfa_enabled: boolean; message: string }>('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    sendVerification: (email: string) =>
      apiFetch<{ success: boolean; message: string }>('/auth/send-verification', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    verifyEmail: (email: string, otp: string) =>
      apiFetch<{ success: boolean; email_verified: boolean; message: string }>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email, otp }),
      }),
    acceptInvitation: (data: { token: string; full_name: string; password: string }) =>
      apiFetch<{ access_token: string; role: string; full_name?: string; email?: string }>('/auth/invitations/accept', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    providers: () =>
      apiFetch<{ success: boolean; has_password: boolean; mfa_enabled: boolean; providers: Array<{ provider: string; email: string; linked_at: string }> }>('/auth/providers'),
    initProviderLink: (
      provider: 'google' | 'github' | 'linkedin',
      data: { current_password?: string; mfa_code?: string; otp_code?: string; return_to?: string; redirect_origin?: string }
    ) =>
      apiFetch<{ success: boolean; link_intent: string }>(`/auth/providers/${provider}/link/init`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    completeOAuthLink: (data: { link_token: string; current_password?: string; otp_code?: string; mfa_code?: string }) =>
      apiFetch<any>('/auth/providers/complete-link', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    exchangeOAuthHandoff: (handoff_token: string) =>
      apiFetch<any>('/auth/oauth/exchange', {
        method: 'POST',
        body: JSON.stringify({ handoff_token }),
      }),
    unlinkProvider: (provider: 'google' | 'github' | 'linkedin') =>
      apiFetch<{ success: boolean; message: string }>(`/auth/providers/${provider}`, {
        method: 'DELETE',
      }),
    refreshSession: () =>
      apiFetch<any>('/auth/token/refresh', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    register: (data: {
      email: string;
      password: string;
      full_name: string;
      role?: string;
      confirm_password?: string;
      invitation_code?: string;
      terms_accepted?: boolean;
      privacy_acknowledged?: boolean;
      'cf-turnstile-response'?: string;
    }) =>
      apiFetch<any>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    profile: (signal?: AbortSignal) => apiFetch<any>('/auth/profile', { signal }),
    changePassword: (data: { current_password: string; new_password: string }) =>
      apiFetch<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateNotificationPreferences: (prefs: {
      email?: boolean;
      push?: boolean;
      in_app?: boolean;
      shortage_alerts?: boolean;
      reminder_minutes_before?: number;
      quiet_hours?: { enabled?: boolean; start?: string; end?: string };
    }) =>
      apiFetch<{ success: boolean; message: string; notification_preferences?: any }>('/auth/notification-preferences', {
        method: 'PATCH',
        body: JSON.stringify(prefs),
      }),
    biometricStatus: (signal?: AbortSignal) =>
      apiFetch<{
        success: boolean;
        enrolled: boolean;
        biometric_registered: boolean;
        consent_given: boolean;
        consent_timestamp: string | null;
        vector_version: string | null;
        updated_at: string | null;
      }>('/auth/biometric-status', { signal }),
    registerBiometric: (formData: FormData) =>
      apiFetch<{ success: boolean; message: string; enrolled: boolean }>('/auth/register-biometric', {
        method: 'POST',
        body: formData,
      }),
    deleteBiometric: () =>
      apiFetch<{ success: boolean; message: string }>('/auth/biometric', { method: 'DELETE' }),
    exportPrivacyData: () => apiFetch<any>('/auth/privacy/export'),
    requestAccountDeletion: (reason?: string) =>
      apiFetch<{ success: boolean; message: string }>('/auth/privacy/delete-request', {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    requestOtp: (email: string) =>
      apiFetch<{ success: boolean; message: string }>('/auth/login-otp/send', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    verifyOtp: (email: string, otp: string) =>
      apiFetch<any>('/auth/login-otp/verify', {
        method: 'POST',
        body: JSON.stringify({ email, otp }),
      }),
    forgotPassword: (email: string) =>
      apiFetch<{ success: boolean; message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    resetPassword: (data: { email: string; otp: string; new_password: string }) =>
      apiFetch<{ success: boolean; message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },
  attendance: {
    dashboard: (signal?: AbortSignal) => apiFetch<any>('/attendance/dashboard', { signal }),
    heatmap: (days = 30, signal?: AbortSignal) => apiFetch<any>(`/attendance/heatmap?days=${days}`, { signal }),
    student: (email: string, params: Record<string, string | number> = {}, signal?: AbortSignal) => {
      const qs = new URLSearchParams(
        Object.entries(params).reduce<Record<string, string>>((acc, [k, v]) => {
          if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
          return acc;
        }, {})
      ).toString();
      return apiFetch<any>(`/attendance/student/${encodeURIComponent(email)}${qs ? `?${qs}` : ''}`, { signal });
    },
    analytics: (email: string, target?: number, signal?: AbortSignal) =>
      apiFetch<any>(`/attendance/student/analytics/${encodeURIComponent(email)}${target != null ? `?target=${target}` : ''}`, { signal }),
    simulateForecast: (data: { target: number; attend_upcoming: number; miss_upcoming: number; subject?: string }) =>
      apiFetch<any>('/attendance/forecast/simulate', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    disputes: {
      list: (signal?: AbortSignal) => apiFetch<{ disputes: any[] }>('/attendance/disputes', { signal }),
      create: (data: {
        session_id: string;
        subject?: string;
        reason_category?: string;
        reason: string;
        requested_status?: 'Present' | 'Excused' | 'Late';
        attendance_id?: string;
        evidence_url?: string;
        evidence_name?: string;
        save_as_draft?: boolean;
      }) =>
        apiFetch<{ success: boolean; id: string; dispute: any }>('/attendance/disputes', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      update: (id: string, data: { reason?: string; requested_status?: string; evidence_url?: string; evidence_name?: string; submit?: boolean }) =>
        apiFetch<{ success: boolean; dispute: any }>(`/attendance/disputes/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(data),
        }),
      withdraw: (id: string) =>
        apiFetch<{ success: boolean; status: string; dispute: any }>(`/attendance/disputes/${encodeURIComponent(id)}/withdraw`, {
          method: 'PATCH',
        }),
      uploadEvidence: (formData: FormData) =>
        apiFetch<{ success: boolean; evidence_url: string; evidence_name: string }>('/attendance/disputes/upload-evidence', {
          method: 'POST',
          body: formData,
        }),
      resolve: (id: string, data: { action: string; remarks?: string; updated_status?: string }) =>
        apiFetch<{ success: boolean; status: string; dispute: any }>(`/attendance/disputes/${encodeURIComponent(id)}/resolve`, {
          method: 'POST',
          body: JSON.stringify(data),
        }),
    },
    batchMark: (data: {
      session_id: string;
      reason?: string;
      records: Array<{ student_email?: string; student_id?: string; usn?: string; status: string; reason?: string }>;
    }) =>
      apiFetch<{ success: boolean; updated_count: number; failed_count: number; updated: any[]; rejected: any[] }>('/attendance/mark/batch', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    markFaceKiosk: (formData: FormData) =>
      apiFetch<any>('/attendance/mark/face/kiosk', {
        method: 'POST',
        body: formData,
      }),
    downloadReport: (email: string, params: Record<string, string> = {}) => {
      const qs = new URLSearchParams(params).toString();
      const fmt = params.format || 'csv';
      const ext = fmt === 'excel' ? 'xls' : fmt === 'html' ? 'html' : 'csv';
      return apiDownload(`/reports/student/${encodeURIComponent(email)}${qs ? `?${qs}` : ''}`, `attendance_report.${ext}`);
    },
    markQr: (sessionId: string, qrCode: string, lat?: number, lng?: number) =>
      apiFetch<any>('/attendance/mark', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          qr_code: qrCode,
          latitude: lat,
          longitude: lng,
        }),
      }),
    markFace: (formData: FormData) =>
      apiFetch<any>('/attendance/mark/face', {
        method: 'POST',
        body: formData,
      }),
    auditLogs: () => apiFetch('/attendance/audit-logs'),
  },
  ai: {
    chat: (message: string, language = 'en', opts: { conversationId?: string; history?: Array<{ role: string; content: string }>; currentRoute?: string; student_email?: string } = {}) =>
      apiFetch<{ success: boolean; conversationId: string; reply: string; message?: any; suggestedActions?: any[]; sources?: any[] }>('/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ message, language, ...opts }),
      }),
    streamChat: async (
      message: string,
      language = 'en',
      opts: {
        conversationId?: string;
        history?: Array<{ role: string; content: string }>;
        currentRoute?: string;
        student_email?: string;
        signal?: AbortSignal;
        onDelta?: (text: string) => void;
        onStatus?: (status: { stage?: string; intent?: string }) => void;
        onDone?: (payload: any) => void;
      } = {}
    ) => {
      const token = getToken();
      const { signal, onDelta, onStatus, onDone, ...bodyOpts } = opts;
      const res = await fetch(`${BASE_URL}/ai/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        signal,
        body: JSON.stringify({ message, language, ...bodyOpts }),
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new ApiError(err?.detail || 'Streaming request failed', res.status);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let finalPayload: any = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        for (const frame of frames) {
          const eventLine = frame.split('\n').find((l) => l.startsWith('event:'));
          const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
          if (!dataLine) continue;
          const eventName = eventLine ? eventLine.slice(6).trim() : 'message';
          const parsed = JSON.parse(dataLine.slice(5).trim());
          if (eventName === 'delta' && parsed?.text) onDelta?.(parsed.text);
          else if (eventName === 'status') onStatus?.(parsed);
          else if (eventName === 'done') {
            finalPayload = parsed;
            onDone?.(parsed);
          } else if (eventName === 'error') {
            throw new ApiError(parsed?.detail || 'Stream error', 400);
          }
        }
      }
      return finalPayload;
    },
    conversations: (signal?: AbortSignal) => apiFetch<{ conversations: any[] }>('/ai/conversations', { signal }),
    updateConversation: (id: string, data: { title?: string; archived?: boolean }) =>
      apiFetch<{ success: boolean; conversation: any }>(`/ai/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    deleteConversation: (id: string) =>
      apiFetch<{ success: boolean }>(`/ai/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    confirmAction: (actionId: string) =>
      apiFetch<{ success: boolean; status: string; result?: any }>(`/ai/actions/${encodeURIComponent(actionId)}/confirm`, {
        method: 'POST',
      }),
    feedback: (data: { responseId: string; rating: 'helpful' | 'not_helpful'; category?: string; feedback?: string; currentRoute?: string }) =>
      apiFetch<{ success: boolean; feedbackId: string }>('/ai/feedback', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },
  academic: {
    timetable: () => apiFetch<any[]>('/academic/timetable'),
    timetableSummary: (signal?: AbortSignal) => apiFetch<any>('/academic/timetable/summary', { signal }),
    downloadTimetableIcs: () => apiDownload('/academic/timetable/export.ics', 'smartface_timetable.ics'),
    announcements: (params: Record<string, string> = {}, signal?: AbortSignal) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch<{ announcements: any[] }>(`/academic/announcements${qs ? `?${qs}` : ''}`, { signal });
    },
    holidays: () => apiFetch('/academic/holidays'),
    calendar: () => apiFetch('/academic/calendar'),
  },
  sessions: {
    active: (signal?: AbortSignal) => apiFetch<{
      is_active: boolean;
      session_id?: string;
      teacher_id?: string;
      subject?: string;
      room?: string;
      start_time?: string;
      duration?: string;
      geofence_enabled?: boolean;
      sessions?: any[];
    }>('/sessions/active', { signal }),
  },
  student: {
    updateProfile: (data: {
      full_name?: string;
      phone?: string;
      dob?: string;
      gender?: string;
      address?: string;
      language_preference?: string;
      theme_preference?: string;
      setup_completed?: boolean;
      workspace_preferences?: {
        reduced_motion?: boolean;
        default_academic_view?: string;
        timetable_view?: string;
        preferred_report_format?: string;
        compact_density?: boolean;
      };
      avatar_url?: string;
    }) =>
      apiFetch<{ success: boolean; message: string; user?: any }>('/auth/update-profile', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    uploadAvatar: (formData: FormData) =>
      apiFetch<{ success: boolean; profilePhotoUrl?: string; avatar_url?: string; user?: any }>('/auth/upload-avatar', {
        method: 'POST',
        body: formData,
      }),
    enrolment: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: any }>('/api/v1/student/enrolment', { signal }),
    subjects: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: { subjects: any[]; policy: any; semester: string } }>('/api/v1/student/subjects', { signal }),
    academicHistory: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: any }>('/api/v1/student/academic-history', { signal }),
    streaks: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: any }>('/api/v1/student/streaks', { signal }),
    digitalId: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: any }>('/api/v1/student/digital-id', { signal }),
    verifyDigitalId: (token: string) => apiFetch<{ success: boolean; valid: boolean; verified_at: string; status: string; institution: string }>(`/api/v1/student/digital-id/verify?token=${encodeURIComponent(token)}`),
    announcements: (params: Record<string, string> = {}, signal?: AbortSignal) => {
      const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
      return apiFetch<{ success: boolean; data: { announcements: any[] } }>(`/api/v1/student/announcements${qs ? `?${qs}` : ''}`, { signal });
    },
    guardians: {
      list: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: { relationships: any[] } }>('/api/v1/student/guardians', { signal }),
      invite: (data: { intended_parent_email?: string; relationship_type?: string }) =>
        apiFetch<{ success: boolean; data: { invitation_id: string; code: string; expires_at: string } }>('/api/v1/student/guardians/invite', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      approve: (id: string) =>
        apiFetch<{ success: boolean; status: string }>(`/api/v1/student/guardians/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
      reject: (id: string) =>
        apiFetch<{ success: boolean; status: string }>(`/api/v1/student/guardians/${encodeURIComponent(id)}/reject`, { method: 'POST' }),
      updatePermissions: (id: string, permissions: Record<string, boolean>) =>
        apiFetch<{ success: boolean; permissions: Record<string, boolean> }>(`/api/v1/student/guardians/${encodeURIComponent(id)}/permissions`, {
          method: 'PATCH',
          body: JSON.stringify({ permissions }),
        }),
      revoke: (id: string, reason?: string) =>
        apiFetch<{ success: boolean; status: string }>(`/api/v1/student/guardians/${encodeURIComponent(id)}/revoke`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        }),
    },
    reports: {
      jobs: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: { jobs: any[] } }>('/api/v1/student/reports/jobs', { signal }),
      create: (data: { report_type: string; format: 'csv' | 'excel' | 'html' | 'json'; filters?: Record<string, string> }) =>
        apiFetch<{ success: boolean; data: { job: any } }>('/api/v1/student/reports/jobs', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      download: (id: string, format = 'csv') =>
        apiDownload(`/api/v1/student/reports/jobs/${encodeURIComponent(id)}/download?format=${encodeURIComponent(format)}`, `student_report_${id.slice(-6)}.${format === 'excel' ? 'xls' : format}`),
      remove: (id: string) =>
        apiFetch<{ success: boolean; deleted: boolean }>(`/api/v1/student/reports/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    support: {
      articles: (params: { q?: string; category?: string } = {}, signal?: AbortSignal) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
        return apiFetch<{ success: boolean; data: { articles: any[] } }>(`/api/v1/student/support/articles${qs ? `?${qs}` : ''}`, { signal });
      },
      tickets: (signal?: AbortSignal) => apiFetch<{ success: boolean; data: { tickets: any[] } }>('/api/v1/student/support/tickets', { signal }),
      createTicket: (data: { category: string; subject: string; description: string; attachment_url?: string; attachment_name?: string }) =>
        apiFetch<{ success: boolean; data: { ticket: any } }>('/api/v1/student/support/tickets', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      uploadAttachment: (formData: FormData) =>
        apiFetch<{ success: boolean; attachment_url: string; attachment_name: string }>('/api/v1/student/support/upload', {
          method: 'POST',
          body: formData,
        }),
      addMessage: (id: string, body: string) =>
        apiFetch<{ success: boolean; data: { ticket: any } }>(`/api/v1/student/support/tickets/${encodeURIComponent(id)}/messages`, {
          method: 'POST',
          body: JSON.stringify({ body }),
        }),
      closeTicket: (id: string) =>
        apiFetch<{ success: boolean; data: { ticket: any } }>(`/api/v1/student/support/tickets/${encodeURIComponent(id)}/close`, {
          method: 'PATCH',
        }),
    },
    securityActivity: (signal?: AbortSignal) =>
      apiFetch<{ success: boolean; data: { events: any[] } }>('/api/v1/student/security-activity', { signal }),
  },
  teacher: {
    dashboard: (signal?: AbortSignal) => apiFetch<any>('/teacher/dashboard', { signal }),
    sessions: (signal?: AbortSignal) => apiFetch<any[]>('/teacher/sessions', { signal }),
    sessionRoster: (sessionId: string, signal?: AbortSignal) =>
      apiFetch<any>(`/teacher/sessions/${encodeURIComponent(sessionId)}/roster`, { signal }),
    students: (search = '', signal?: AbortSignal) =>
      apiFetch<any[]>(`/teacher/students${search ? `?search=${encodeURIComponent(search)}` : ''}`, { signal }),
    studentsMeta: (params: Record<string, string> = {}, signal?: AbortSignal) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
      ).toString();
      return apiFetch<any>(`/teacher/students/meta${qs ? `?${qs}` : ''}`, { signal });
    },
    studentHistory: (email: string, signal?: AbortSignal) =>
      apiFetch<any>(`/teacher/students/${encodeURIComponent(email)}/history`, { signal }),
    analytics: (subject?: string, signal?: AbortSignal) =>
      apiFetch<any>(`/teacher/analytics${subject && subject !== 'all' ? `?subject=${encodeURIComponent(subject)}` : ''}`, { signal }),
    logIntervention: (data: {
      student_email: string;
      subject?: string;
      risk_level?: string;
      action_taken?: 'note' | 'reminder_sent' | 'escalated' | 'counseling_scheduled';
      note: string;
      escalated_to?: string;
    }) =>
      apiFetch<{ success: boolean; intervention: any }>('/teacher/interventions', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    sendAlert: (data: { student_email: string; title?: string; message: string; priority?: string }) =>
      apiFetch<{ success: boolean; recipient: string; parent_notified: boolean }>('/notifications/send', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    kioskDiagnostics: (signal?: AbortSignal) =>
      apiFetch<any>('/teacher/kiosk/diagnostics', { signal }),
    reportSummary: (params: Record<string, string>) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
      ).toString();
      return apiFetch<any>(`/teacher/reports/summary${qs ? `?${qs}` : ''}`);
    },
    exportReportDownload: (params: Record<string, string>) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
      ).toString();
      const fmt = (params.format || 'csv').toLowerCase();
      const ext = fmt === 'xlsx' || fmt === 'excel' ? 'xls' : (fmt === 'html' || fmt === 'pdf' ? 'html' : 'csv');
      return apiDownload(`/teacher/reports/export${qs ? `?${qs}` : ''}`, `teacher_attendance_report.${ext}`);
    },
    exportReport: (params: Record<string, string>) => {
      const qs = new URLSearchParams(params).toString();
      const url = `${BASE_URL}/teacher/reports/export${qs ? `?${qs}` : ''}`;
      const token = getToken();
      return fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    },
    announcements: {
      list: (signal?: AbortSignal) => apiFetch<{ announcements: any[] }>('/teacher/announcements', { signal }),
      create: (data: Record<string, unknown>) =>
        apiFetch<{ success: boolean; announcement: any }>('/teacher/announcements', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      remove: (id: string) =>
        apiFetch<{ success: boolean }>(`/teacher/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    broadcast: (title: string, message: string, priority = 'Normal', extra: Record<string, unknown> = {}) =>
      apiFetch('/teacher/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({ title, message, priority, ...extra }),
      }),
    startSession: (
      teacherEmail: string,
      subject: string,
      room = 'Main Hall',
      durationMinutes = 60,
      options: Record<string, unknown> = {}
    ) =>
      apiFetch<{ session_id: string; status?: string; already_active?: boolean; message: string }>('/sessions/start', {
        method: 'POST',
        body: JSON.stringify({
          teacher_email: teacherEmail,
          subject,
          room,
          duration_minutes: durationMinutes,
          ...options,
        }),
      }),
    transitionSession: (
      sessionId: string,
      action: string,
      payload: { reason?: string; extend_minutes?: number; auto_mark_absent?: boolean } = {}
    ) =>
      apiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/transition`, {
        method: 'POST',
        body: JSON.stringify({ action, ...payload }),
      }),
    regenerateQr: (sessionId: string, rotationSeconds?: number) =>
      apiFetch<any>(`/sessions/${encodeURIComponent(sessionId)}/qr-regenerate`, {
        method: 'POST',
        body: JSON.stringify(rotationSeconds ? { rotation_seconds: rotationSeconds } : {}),
      }),
    timetable: {
      list: (signal?: AbortSignal) => apiFetch<any[]>('/teacher/timetable', { signal }),
      conflicts: (signal?: AbortSignal) => apiFetch<any>('/academic/timetable/conflicts', { signal }),
      create: (body: Record<string, unknown>) =>
        apiFetch('/teacher/timetable', { method: 'POST', body: JSON.stringify(body) }),
      update: (id: string, body: Record<string, unknown>) =>
        apiFetch(`/teacher/timetable/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
      remove: (id: string) => apiFetch(`/teacher/timetable/${id}`, { method: 'DELETE' }),
    },
    stopSession: (sessionId: string) =>
      apiFetch('/sessions/stop', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId }),
      }),
    qrToken: (sessionId: string) => apiFetch<any>(`/sessions/${sessionId}/qr-token`),
  },
  leave: {
    pending: () => apiFetch('/leave/admin/pending'),
    teacherList: (params: Record<string, string> = {}, signal?: AbortSignal) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
      ).toString();
      return apiFetch<{ leaves: any[]; total: number }>(`/leave/teacher${qs ? `?${qs}` : ''}`, { signal });
    },
    student: (email: string, signal?: AbortSignal) => apiFetch<any[]>(`/leave/student/${encodeURIComponent(email)}`, { signal }),
    apply: (data: {
      user_id: string;
      reason: string;
      start_date: string;
      end_date: string;
      category?: string;
      document_url?: string;
      document_name?: string;
      save_as_draft?: boolean;
    }) =>
      apiFetch<{ success?: boolean; message: string; id: string; leave?: any }>('/leave/apply', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    previewSessions: (startDate: string, endDate: string) =>
      apiFetch<{ success: boolean; duration_days: number; affected_count: number; affected_sessions: any[] }>(
        `/leave/preview-sessions?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
      ),
    update: (leaveId: string, data: { reason?: string; start_date?: string; end_date?: string; category?: string; document_url?: string; document_name?: string; submit?: boolean }) =>
      apiFetch<{ success: boolean; leave: any }>(`/leave/${encodeURIComponent(leaveId)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    uploadDocument: (formData: FormData) =>
      apiFetch<{ success: boolean; document_url: string; document_name: string }>('/leave/upload-document', {
        method: 'POST',
        body: formData,
      }),
    withdraw: (leaveId: string) =>
      apiFetch<{ success: boolean; message: string; status: string }>(`/leave/${encodeURIComponent(leaveId)}/withdraw`, {
        method: 'PATCH',
      }),
    action: (leaveId: string, status: string, remarks: string) =>
      apiFetch('/leave/action', {
        method: 'PATCH',
        body: JSON.stringify({ leave_id: leaveId, status, remarks }),
      }),
  },
  admin: {
    stats: (params: Record<string, string> = {}) => {
      const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
      return apiFetch<any>(`/management/stats${qs ? `?${qs}` : ''}`);
    },
    threats: () => apiFetch<any[]>('/management/threats'),
    calibration: {
      get: () => apiFetch<any>('/management/calibration'),
      update: (data: { similarity_threshold: number; liveness_required?: boolean; retention_days?: number }) =>
        apiFetch<any>('/management/calibration', { method: 'PATCH', body: JSON.stringify(data) }),
    },
    users: (params: string | Record<string, string | number> = '') => {
      if (typeof params === 'string') {
        return apiFetch<any>(`/management/users${params ? `?q=${encodeURIComponent(params)}` : ''}`);
      }
      const qs = new URLSearchParams(
        Object.entries(params).reduce<Record<string, string>>((acc, [k, v]) => {
          if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
          return acc;
        }, {})
      ).toString();
      return apiFetch<any>(`/management/users${qs ? `?${qs}` : ''}`);
    },
    createUser: (data: Record<string, unknown>) =>
      apiFetch<any>('/management/users', { method: 'POST', body: JSON.stringify(data) }),
    updateUser: (id: string, data: Record<string, unknown>) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
    updateUserStatus: (id: string, status: string, reason?: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      }),
    deleteUser: (id: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    archiveUser: (id: string, reason?: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/archive`, { method: 'POST', body: JSON.stringify({ reason }) }),
    restoreUser: (id: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
    inviteUser: (id: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/invite`, { method: 'POST' }),
    transferUser: (id: string, data: { department?: string; course?: string; semester?: string; section?: string; academic_year?: string; effective_date?: string; reason?: string }) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/transfer`, { method: 'POST', body: JSON.stringify(data) }),
    userActivity: (id: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/activity`),
    dependencies: (type: string, id: string) =>
      apiFetch<any>(`/management/dependencies/${encodeURIComponent(type)}/${encodeURIComponent(id)}`),
    bulkStatus: (user_ids: string[], status: 'active' | 'suspended' | 'archived', reason?: string) =>
      apiFetch<any>('/management/users/bulk-status', { method: 'POST', body: JSON.stringify({ user_ids, status, reason }) }),
    bulkAssign: (data: { student_ids: string[]; department?: string; course?: string; semester?: string; section?: string; academic_year?: string }) =>
      apiFetch<any>('/management/users/bulk-assign', { method: 'POST', body: JSON.stringify(data) }),
    promotePreview: (data: { student_ids: string[]; target_semester?: string; target_section?: string; target_academic_year?: string }) =>
      apiFetch<any>('/management/students/promote/preview', { method: 'POST', body: JSON.stringify(data) }),
    assignTeacher: (id: string, data: { department?: string; assigned_subjects?: string[]; assigned_sections?: string[] }) =>
      apiFetch<any>(`/management/teachers/${encodeURIComponent(id)}/assign`, { method: 'POST', body: JSON.stringify(data) }),
    teacherWorkload: (id: string) =>
      apiFetch<any>(`/management/teachers/${encodeURIComponent(id)}/workload`),
    userDetail: (id: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}`),
    patchUserProfile: (id: string, data: Record<string, unknown>) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
    suspendUser: (id: string, reason?: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) }),
    reactivateUser: (id: string, reason?: string, academic_override?: Record<string, string>) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/reactivate`, { method: 'POST', body: JSON.stringify({ reason, academic_override }) }),
    recoveryRequest: (id: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/recovery-request`, { method: 'POST' }),
    userSessions: (id: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/sessions`),
    revokeUserSession: (id: string, session_id?: string, reason?: string) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/revoke-session`, { method: 'POST', body: JSON.stringify({ session_id, reason }) }),
    assignUserRole: (id: string, data: Record<string, unknown>) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/assign-role`, { method: 'POST', body: JSON.stringify(data) }),
    revokeUserRole: (id: string, data: Record<string, unknown>) =>
      apiFetch<any>(`/management/users/${encodeURIComponent(id)}/revoke-role`, { method: 'POST', body: JSON.stringify(data) }),
    bulkUpdateUsers: (data: Record<string, unknown>) =>
      apiFetch<any>('/management/users/bulk-update', { method: 'POST', body: JSON.stringify(data) }),
    bulkArchiveUsers: (user_ids: string[], reason?: string) =>
      apiFetch<any>('/management/users/bulk-archive', { method: 'POST', body: JSON.stringify({ user_ids, reason }) }),
    bulkRestoreUsers: (user_ids: string[], reason?: string) =>
      apiFetch<any>('/management/users/bulk-restore', { method: 'POST', body: JSON.stringify({ user_ids, reason }) }),
    importPreview: (data: { users?: any[]; csv_text?: string; column_map?: Record<string, string>; default_role?: string }) =>
      apiFetch<any>('/management/users/import/preview', { method: 'POST', body: JSON.stringify(data) }),
    importConfirm: (data: { users?: any[]; csv_text?: string; column_map?: Record<string, string>; default_role?: string; send_invites?: boolean }) =>
      apiFetch<any>('/management/users/import/confirm', { method: 'POST', body: JSON.stringify(data) }),
    downloadImportTemplate: (type = 'student') =>
      apiDownload(`/management/users/import/template?type=${encodeURIComponent(type)}`, `${type}_import_template.csv`),
    exportUsers: (params: Record<string, string> = {}, format: 'csv' | 'excel' = 'csv') => {
      const qs = new URLSearchParams({ ...params, format }).toString();
      return apiDownload(`/management/users/export?${qs}`, `users_export.${format === 'excel' ? 'xls' : 'csv'}`);
    },
    bulkPreview: (users: any[], default_role = 'student') =>
      apiFetch<any>('/management/users/bulk/preview', {
        method: 'POST',
        body: JSON.stringify({ users, default_role }),
      }),
    bulkImport: (users: any[], default_role = 'student') =>
      apiFetch<any>('/management/users/bulk', {
        method: 'POST',
        body: JSON.stringify({ users, default_role }),
      }),
    promoteStudents: (data: { student_ids: string[]; target_semester?: string; target_section?: string; target_academic_year?: string; archive_graduated?: boolean }) =>
      apiFetch<any>('/management/students/promote', { method: 'POST', body: JSON.stringify(data) }),
    exportStudentsCsv: () => apiDownload('/management/students/export', 'students_export.csv'),
    parents: {
      list: () => apiFetch<any>('/management/parents'),
      relationships: (status = 'all') => apiFetch<any>(`/management/parents/relationships?status=${encodeURIComponent(status)}`),
      invite: (data: { student_email: string; parent_email?: string; relationship_type?: string }) =>
        apiFetch<any>('/management/parents/invite', { method: 'POST', body: JSON.stringify(data) }),
      link: (parent_email: string, student_email: string, relationship_type = 'legal_guardian') =>
        apiFetch<any>('/management/parents/link', { method: 'POST', body: JSON.stringify({ parent_email, student_email, relationship_type }) }),
      unlink: (parent_email: string, student_email: string, reason?: string) =>
        apiFetch<any>('/management/parents/unlink', { method: 'DELETE', body: JSON.stringify({ parent_email, student_email, reason }) }),
      updateRelationship: (id: string, data: { action?: string; permissions?: Record<string, boolean>; reason?: string }) =>
        apiFetch<any>(`/management/parents/relationships/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
    },
    departments: {
      list: () => apiFetch<any>('/management/departments'),
      create: (data: { name: string; code: string; hod_email?: string; description?: string; campus?: string }) =>
        apiFetch<any>('/management/departments', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: { name?: string; code?: string; hod_email?: string; description?: string; campus?: string }) =>
        apiFetch<any>(`/management/departments/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
      archive: (id: string) => apiFetch<any>(`/management/departments/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
      restore: (id: string) => apiFetch<any>(`/management/departments/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
      remove: (id: string) => apiFetch<any>(`/management/departments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    courses: {
      list: () => apiFetch<any>('/management/courses'),
      create: (data: { department_id: string; name: string; code: string; credits?: number; duration_years?: number; total_semesters?: number }) =>
        apiFetch<any>('/management/courses', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/courses/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
      archive: (id: string) => apiFetch<any>(`/management/courses/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
      restore: (id: string) => apiFetch<any>(`/management/courses/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
      remove: (id: string) => apiFetch<any>(`/management/courses/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    subjects: {
      list: (params: Record<string, string> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return apiFetch<any>(`/management/subjects${qs ? `?${qs}` : ''}`);
      },
      create: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/subjects', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/subjects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
      archive: (id: string) => apiFetch<any>(`/management/subjects/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
      restore: (id: string) => apiFetch<any>(`/management/subjects/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
      remove: (id: string) => apiFetch<any>(`/management/subjects/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    sections: {
      list: () => apiFetch<any>('/management/sections'),
      create: (data: { course_id: string; name: string; semester: number; academic_year: string; coordinator_email?: string; classroom?: string; capacity?: number }) =>
        apiFetch<any>('/management/sections', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/sections/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
      archive: (id: string) => apiFetch<any>(`/management/sections/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
      restore: (id: string) => apiFetch<any>(`/management/sections/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
      remove: (id: string) => apiFetch<any>(`/management/sections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    academicYears: {
      list: () => apiFetch<any>('/management/academic-years'),
      create: (data: { name: string; start_date: string; end_date: string; status?: string }) =>
        apiFetch<any>('/management/academic-years', { method: 'POST', body: JSON.stringify(data) }),
      activate: (id: string) => apiFetch<any>(`/management/academic-years/${encodeURIComponent(id)}/activate`, { method: 'POST' }),
      close: (id: string) => apiFetch<any>(`/management/academic-years/${encodeURIComponent(id)}/close`, { method: 'POST' }),
      archive: (id: string) => apiFetch<any>(`/management/academic-years/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
    },
    semesters: {
      list: () => apiFetch<any>('/management/semesters'),
      create: (data: { name: string; academic_year: string; start_date?: string; end_date?: string; status?: string }) =>
        apiFetch<any>('/management/semesters', { method: 'POST', body: JSON.stringify(data) }),
      updateStatus: (termId: string, status: 'draft' | 'active' | 'closed') =>
        apiFetch<any>(`/management/semesters/${encodeURIComponent(termId)}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    },
    timetable: {
      list: () => apiFetch<any>('/academic/timetable/institution'),
      create: (data: { user_id: string; subject: string; day: string; time: string; room?: string; teacher_email?: string; subject_code?: string; session_type?: string; status?: string }) =>
        apiFetch<any>('/academic/timetable', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/academic/timetable/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
      cancel: (id: string, data: { is_cancelled?: boolean; reason?: string; substitute_faculty?: string; rescheduled_to?: string }) =>
        apiFetch<any>(`/management/timetable/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify(data) }),
      publishDrafts: () => apiFetch<any>('/management/timetable/publish-drafts', { method: 'POST' }),
      remove: (id: string) => apiFetch<any>(`/academic/timetable/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      conflicts: () => apiFetch<any>('/academic/timetable/conflicts'),
    },
    academicsV1: {
      dashboard: () => apiFetch<any>('/management/academics/dashboard'),
      hierarchyOptions: (params: Record<string, string> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
        return apiFetch<any>(`/management/academics/hierarchy-options${qs ? `?${qs}` : ''}`);
      },
      validation: () => apiFetch<any>('/management/academics/validation'),
      list: (resource: string, params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(
          Object.entries(params).reduce<Record<string, string>>((acc, [k, v]) => {
            if (v !== undefined && v !== null && v !== '' && (k === 'q' || v !== 'all')) acc[k] = String(v);
            return acc;
          }, {})
        ).toString();
        return apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}${qs ? `?${qs}` : ''}`);
      },
      detail: (resource: string, id: string) =>
        apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}/${encodeURIComponent(id)}`),
      create: (resource: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}`, { method: 'POST', body: JSON.stringify(data) }),
      update: (resource: string, id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
      action: (resource: string, id: string, act: string, data: Record<string, unknown> = {}) =>
        apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST', body: JSON.stringify(data) }),
      bulk: (resource: string, ids: string[], act: string) =>
        apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}/bulk`, { method: 'POST', body: JSON.stringify({ ids, action: act }) }),
      remove: (resource: string, id: string) =>
        apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      dependencies: (resource: string, id: string) =>
        apiFetch<any>(`/management/academics/${encodeURIComponent(resource)}/${encodeURIComponent(id)}/dependencies`),
      importTemplate: (type: string) =>
        apiDownload(`/management/academics/import/template?type=${encodeURIComponent(type)}`, `${type}_template.csv`),
      importPreview: (resource_type: string, csv_text: string) =>
        apiFetch<any>('/management/academics/import/preview', { method: 'POST', body: JSON.stringify({ resource_type, csv_text }) }),
      importConfirm: (resource_type: string, csv_text: string) =>
        apiFetch<any>('/management/academics/import/confirm', { method: 'POST', body: JSON.stringify({ resource_type, csv_text }) }),
      exportCsv: (resource_type: string, format: 'csv' | 'excel' = 'csv') =>
        apiDownload(`/management/academics/export?resource_type=${encodeURIComponent(resource_type)}&format=${format}`, `academics_${resource_type}.${format === 'excel' ? 'xls' : 'csv'}`),
    },
    attendanceLedger: (params: Record<string, string | number> = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).reduce<Record<string, string>>((acc, [k, v]) => {
          if (v !== undefined && v !== null && v !== '' && (k === 'q' || v !== 'all')) acc[k] = String(v);
          return acc;
        }, {})
      ).toString();
      return apiFetch<any>(`/management/attendance${qs ? `?${qs}` : ''}`);
    },
    correctAttendance: (id: string, data: { status: string; reason: string; confirm_finalised_override?: boolean }) =>
      apiFetch<any>(`/management/attendance/${encodeURIComponent(id)}/correct`, { method: 'POST', body: JSON.stringify(data) }),
    sessions: {
      list: () => apiFetch<any>('/management/sessions'),
      roster: (id: string) => apiFetch<any>(`/management/sessions/${encodeURIComponent(id)}/roster`),
      updateStatus: (id: string, is_active: boolean, reason: string) =>
        apiFetch<any>(`/management/sessions/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ is_active, reason }) }),
      finalise: (id: string, reason?: string) =>
        apiFetch<any>(`/management/sessions/${encodeURIComponent(id)}/finalise`, { method: 'POST', body: JSON.stringify({ reason }) }),
      cancel: (id: string, reason: string) =>
        apiFetch<any>(`/management/sessions/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
    },
    holidays: {
      list: () => apiFetch<any>('/management/holidays'),
      create: (data: { name: string; date: string; type?: string; description?: string }) =>
        apiFetch<any>('/management/holidays', { method: 'POST', body: JSON.stringify(data) }),
      remove: (id: string) => apiFetch<any>(`/management/holidays/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    policy: {
      get: () => apiFetch<any>('/management/policy'),
      preview: (
        min_percentage: number,
        credits?: { late_counts_as_present?: boolean; excused_counts_as_present?: boolean; approved_leave_counts_as_present?: boolean }
      ) =>
        apiFetch<any>('/management/policy/preview', {
          method: 'POST',
          body: JSON.stringify({ min_percentage, ...(credits || {}) }),
        }),
      update: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/policy', { method: 'PUT', body: JSON.stringify(data) }),
    },
    leaveRules: {
      get: () => apiFetch<any>('/management/leave/rules'),
      update: (data: Record<string, unknown>) => apiFetch<any>('/management/leave/rules', { method: 'PUT', body: JSON.stringify(data) }),
    },
    clarifyLeave: (id: string, remarks: string) =>
      apiFetch<any>(`/management/leave/${encodeURIComponent(id)}/clarify`, { method: 'POST', body: JSON.stringify({ remarks }) }),
    reverseLeave: (id: string, status: string, remarks: string) =>
      apiFetch<any>(`/management/leave/${encodeURIComponent(id)}/reverse`, { method: 'POST', body: JSON.stringify({ status, remarks }) }),
    assignDispute: (id: string, reviewer_email: string) =>
      apiFetch<any>(`/management/disputes/${encodeURIComponent(id)}/assign`, { method: 'POST', body: JSON.stringify({ reviewer_email }) }),
    devices: {
      list: () => apiFetch<any>('/management/devices'),
      register: (data: { device_id: string; name: string; device_type?: string; campus?: string; classroom?: string }) =>
        apiFetch<any>('/management/devices', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/devices/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
      approve: (id: string) => apiFetch<any>(`/management/devices/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
      connectivity: (id: string) => apiFetch<any>(`/management/devices/${encodeURIComponent(id)}/connectivity`),
      rotateCredential: (id: string) =>
        apiFetch<any>(`/management/devices/${encodeURIComponent(id)}/rotate-credential`, { method: 'POST' }),
      revoke: (id: string, reason?: string) =>
        apiFetch<any>(`/management/devices/${encodeURIComponent(id)}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) }),
      archive: (id: string) => apiFetch<any>(`/management/devices/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
    },
    biometrics: {
      list: () => apiFetch<any>('/management/biometrics'),
      action: (userId: string, action: 'suspend' | 'reenable' | 'revoke', reason?: string) =>
        apiFetch<any>(`/management/biometrics/${encodeURIComponent(userId)}/${action}`, { method: 'POST', body: JSON.stringify({ reason }) }),
      eraseUser: (id: string) => apiFetch<any>(`/management/users/${encodeURIComponent(id)}/biometrics`, { method: 'DELETE' }),
    },
    disputes: (status = 'all') => apiFetch<any>(`/management/disputes?status=${encodeURIComponent(status)}`),
    leaves: (status = 'all') => apiFetch<any>(`/management/leaves?status=${encodeURIComponent(status)}`),
    announcements: {
      list: (status = 'all') => apiFetch<any>(`/management/announcements?status=${encodeURIComponent(status)}`),
      create: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/announcements', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/announcements/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
      action: (id: string, action: 'publish' | 'cancel' | 'archive' | 'pin' | 'unpin') =>
        apiFetch<any>(`/management/announcements/${encodeURIComponent(id)}/${action}`, { method: 'POST' }),
      remove: (id: string) => apiFetch<any>(`/management/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    broadcast: (data: { title: string; message: string; target_role?: string; department?: string; priority?: string }) =>
      apiFetch<any>('/management/notifications/broadcast', { method: 'POST', body: JSON.stringify(data) }),
    notificationDeliveries: (status = 'all') =>
      apiFetch<any>(`/management/notifications/deliveries?status=${encodeURIComponent(status)}`),
    retryDelivery: (id: string) =>
      apiFetch<any>(`/management/notifications/deliveries/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
    updateNotificationPolicy: (data: Record<string, boolean>) =>
      apiFetch<any>('/management/notifications/policy', { method: 'PUT', body: JSON.stringify(data) }),
    security: {
      logs: (status = 'all') => apiFetch<any[]>(`/security/logs?status=${encodeURIComponent(status)}`),
      updateIncident: (data: { log_id: string; status: string; assigned_to?: string; resolution_notes?: string; severity?: string }) =>
        apiFetch<any>('/security/acknowledge', { method: 'POST', body: JSON.stringify(data) }),
    },
    roles: {
      list: () => apiFetch<any>('/management/roles'),
      create: (data: Record<string, unknown>) => apiFetch<any>('/management/roles', { method: 'POST', body: JSON.stringify(data) }),
      assignUserPermissions: (userId: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/users/${encodeURIComponent(userId)}/permissions`, { method: 'POST', body: JSON.stringify(data) }),
    },
    reports: {
      jobs: () => apiFetch<any>('/management/reports/jobs'),
      generate: (data: { category: string; format?: string; filters?: Record<string, unknown> }) =>
        apiFetch<any>('/management/reports/generate', { method: 'POST', body: JSON.stringify(data) }),
      download: (id: string, format = 'csv') =>
        apiDownload(`/management/reports/jobs/${encodeURIComponent(id)}/download?format=${format}`, `report_${id}.${format === 'excel' ? 'xls' : format}`),
      remove: (id: string) => apiFetch<any>(`/management/reports/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    governance: {
      requests: () => apiFetch<any>('/management/governance/requests'),
      createRequest: (data: { request_type: string; target_email: string; reason?: string }) =>
        apiFetch<any>('/management/governance/requests', { method: 'POST', body: JSON.stringify(data) }),
      reviewRequest: (id: string, decision: 'approved' | 'rejected', notes?: string) =>
        apiFetch<any>(`/management/governance/requests/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify({ decision, notes }) }),
    },
    nexa: {
      getConfig: () => apiFetch<any>('/management/nexa/admin-config'),
      updateConfig: (data: Record<string, unknown>) => apiFetch<any>('/management/nexa/admin-config', { method: 'PUT', body: JSON.stringify(data) }),
    },
    auditLogs: (module = 'all', params: Record<string, string> = {}) => {
      const qs = new URLSearchParams({ module, ...params }).toString();
      return apiFetch<any>(`/management/audit-logs?${qs}`);
    },
    exportAuditLogsCsv: () => apiDownload('/management/audit-logs/export', 'audit_trail.csv'),
    backups: () => apiFetch<any>('/management/backups'),
    verifyBackup: () => apiFetch<any>('/management/backups/verify', { method: 'POST' }),
    exportDepartmentReport: (dept: string, format: 'csv' | 'excel' = 'csv') =>
      apiDownload(`/reports/department/${encodeURIComponent(dept)}?format=${format}`, `dept_${dept}.${format === 'excel' ? 'xls' : 'csv'}`),
    settings: {
      get: () => apiFetch<any>('/management/settings'),
      update: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/settings', { method: 'PUT', body: JSON.stringify(data) }),
    },
    enrolmentV1: {
      dashboard: () => apiFetch<any>('/management/enrolment/dashboard'),
      validation: () => apiFetch<any>('/management/enrolment/validation'),
      studentHistory: (studentId: string) =>
        apiFetch<any>(`/management/enrolment/students/${encodeURIComponent(studentId)}/history`),
      studentSubjects: (studentId: string, enrolmentId?: string) => {
        const qs = enrolmentId ? `?enrolment_id=${encodeURIComponent(enrolmentId)}` : '';
        return apiFetch<any>(`/management/enrolment/students/${encodeURIComponent(studentId)}/subjects${qs}`);
      },
      offerings: (params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).reduce<Record<string, string>>((a, [k, v]) => {
          if (v !== undefined && v !== null && v !== '' && v !== 'all') a[k] = String(v);
          return a;
        }, {})).toString();
        return apiFetch<any>(`/management/enrolment/offerings${qs ? `?${qs}` : ''}`);
      },
      registerSubject: (studentId: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/enrolment/students/${encodeURIComponent(studentId)}/register-subject`, { method: 'POST', body: JSON.stringify(data) }),
      endRegistration: (id: string, data: Record<string, unknown> = {}) =>
        apiFetch<any>(`/management/enrolment/registrations/${encodeURIComponent(id)}/end`, { method: 'POST', body: JSON.stringify(data) }),
      assignSection: (studentId: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/enrolment/students/${encodeURIComponent(studentId)}/assign-section`, { method: 'POST', body: JSON.stringify(data) }),
      withdraw: (studentId: string, data: Record<string, unknown> = {}) =>
        apiFetch<any>(`/management/enrolment/students/${encodeURIComponent(studentId)}/withdraw`, { method: 'POST', body: JSON.stringify(data) }),
      academicBreak: (studentId: string, data: Record<string, unknown> = {}) =>
        apiFetch<any>(`/management/enrolment/students/${encodeURIComponent(studentId)}/break`, { method: 'POST', body: JSON.stringify(data) }),
      readmit: (studentId: string, data: Record<string, unknown> = {}) =>
        apiFetch<any>(`/management/enrolment/students/${encodeURIComponent(studentId)}/readmit`, { method: 'POST', body: JSON.stringify(data) }),
      importTemplate: () => apiDownload('/management/enrolment/import/template', 'enrolment_import_template.csv'),
      importPreview: (rows: Record<string, unknown>[]) =>
        apiFetch<any>('/management/enrolment/import/preview', { method: 'POST', body: JSON.stringify({ rows }) }),
      importConfirm: (rows: Record<string, unknown>[]) =>
        apiFetch<any>('/management/enrolment/import/confirm', { method: 'POST', body: JSON.stringify({ rows }) }),
      admissions: {
        list: (params: Record<string, string | number> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).reduce<Record<string, string>>((a, [k, v]) => {
            if (v !== undefined && v !== null && v !== '' && (k === 'q' || v !== 'all')) a[k] = String(v);
            return a;
          }, {})).toString();
          return apiFetch<any>(`/management/enrolment/admissions${qs ? `?${qs}` : ''}`);
        },
        create: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/admissions', { method: 'POST', body: JSON.stringify(data) }),
        action: (id: string, act: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/enrolment/admissions/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST', body: JSON.stringify(data) }),
        exportCsv: () => apiDownload('/management/enrolment/admissions/export', 'admissions.csv'),
      },
      enrolments: {
        list: (params: Record<string, string | number> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).reduce<Record<string, string>>((a, [k, v]) => {
            if (v !== undefined && v !== null && v !== '' && (k === 'q' || v !== 'all')) a[k] = String(v);
            return a;
          }, {})).toString();
          return apiFetch<any>(`/management/enrolment/enrolments${qs ? `?${qs}` : ''}`);
        },
        create: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/enrolments', { method: 'POST', body: JSON.stringify(data) }),
        action: (id: string, act: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/enrolment/enrolments/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST', body: JSON.stringify(data) }),
        exportCsv: (status = '') => {
          const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
          return apiDownload(`/management/enrolment/enrolments/export${qs}`, 'academic_enrolments.csv');
        },
      },
      identifiers: {
        policy: () => apiFetch<any>('/management/enrolment/identifiers/policy'),
        updatePolicy: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/identifiers/policy', { method: 'PATCH', body: JSON.stringify(data) }),
        history: (params: Record<string, string | number> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).reduce<Record<string, string>>((a, [k, v]) => {
            if (v !== undefined && v !== null && v !== '' && v !== 'all') a[k] = String(v);
            return a;
          }, {})).toString();
          return apiFetch<any>(`/management/enrolment/identifiers/history${qs ? `?${qs}` : ''}`);
        },
        preview: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/identifiers/preview', { method: 'POST', body: JSON.stringify(data) }),
        assign: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/identifiers/assign', { method: 'POST', body: JSON.stringify(data) }),
        bulkAllocate: (data: Record<string, unknown> = {}) =>
          apiFetch<any>('/management/enrolment/identifiers/bulk-allocate', { method: 'POST', body: JSON.stringify(data) }),
        exportCsv: () => apiDownload('/management/enrolment/identifiers/export', 'student_identifiers.csv'),
      },
      holds: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/enrolment/holds${qs ? `?${qs}` : ''}`);
        },
        create: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/holds', { method: 'POST', body: JSON.stringify(data) }),
        action: (id: string, act: string, reasonOrData: string | Record<string, unknown> = '') =>
          apiFetch<any>(`/management/enrolment/holds/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, {
            method: 'POST',
            body: JSON.stringify(typeof reasonOrData === 'string' ? { reason: reasonOrData } : reasonOrData),
          }),
      },
      completion: {
        list: () => apiFetch<any>('/management/enrolment/completion'),
        confirm: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/completion/confirm', { method: 'POST', body: JSON.stringify(data) }),
        exportCsv: () => apiDownload('/management/enrolment/completion/export', 'programme_completions.csv'),
      },
      transfers: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/enrolment/transfers${qs ? `?${qs}` : ''}`);
        },
        preview: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/transfers/preview', { method: 'POST', body: JSON.stringify(data) }),
        confirm: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/transfers/confirm', { method: 'POST', body: JSON.stringify(data) }),
        action: (id: string, act: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/enrolment/transfers/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST', body: JSON.stringify(data) }),
      },
      progression: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/enrolment/progression${qs ? `?${qs}` : ''}`);
        },
        preview: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/progression/preview', { method: 'POST', body: JSON.stringify(data) }),
        confirm: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/enrolment/progression/confirm', { method: 'POST', body: JSON.stringify(data) }),
        retry: (batchId: string) =>
          apiFetch<any>(`/management/enrolment/progression/${encodeURIComponent(batchId)}/retry`, { method: 'POST' }),
      },
    },
    facultyV1: {
      dashboard: () => apiFetch<any>('/management/faculty/dashboard'),
      conflicts: (params: Record<string, string> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return apiFetch<any>(`/management/faculty/conflicts${qs ? `?${qs}` : ''}`);
      },
      recommendations: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/faculty/recommendations', { method: 'POST', body: JSON.stringify(data) }),
      exportReport: (type: 'assignments' | 'workload' = 'assignments') =>
        apiDownload(`/management/faculty/reports/export?type=${encodeURIComponent(type)}`, `faculty_${type}.csv`),
      policies: {
        list: () => apiFetch<any>('/management/faculty/policies'),
        create: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/faculty/policies', { method: 'POST', body: JSON.stringify(data) }),
        publish: (id: string) =>
          apiFetch<any>(`/management/faculty/policies/${encodeURIComponent(id)}/publish`, { method: 'POST' }),
      },
      departments: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/faculty/departments${qs ? `?${qs}` : ''}`);
        },
        assign: (facultyId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/faculty/${encodeURIComponent(facultyId)}/departments`, { method: 'POST', body: JSON.stringify(data) }),
        revoke: (id: string, reason = '') =>
          apiFetch<any>(`/management/faculty/departments/${encodeURIComponent(id)}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) }),
      },
      eligibility: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/faculty/eligibility${qs ? `?${qs}` : ''}`);
        },
        grant: (facultyId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/faculty/${encodeURIComponent(facultyId)}/eligibility`, { method: 'POST', body: JSON.stringify(data) }),
        remove: (id: string) =>
          apiFetch<any>(`/management/faculty/eligibility/${encodeURIComponent(id)}/remove`, { method: 'POST' }),
      },
      assignments: {
        list: (params: Record<string, string | number> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).reduce<Record<string, string>>((a, [k, v]) => {
            if (v !== undefined && v !== null && v !== '' && v !== 'all') a[k] = String(v);
            return a;
          }, {})).toString();
          return apiFetch<any>(`/management/faculty/assignments${qs ? `?${qs}` : ''}`);
        },
        create: (facultyId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/faculty/${encodeURIComponent(facultyId)}/assignments`, { method: 'POST', body: JSON.stringify(data) }),
        bulkCreate: (items: Record<string, unknown>[]) =>
          apiFetch<any>('/management/faculty/assignments/bulk', { method: 'POST', body: JSON.stringify({ items }) }),
        dependencies: (id: string) =>
          apiFetch<any>(`/management/faculty/assignments/${encodeURIComponent(id)}/dependencies`),
        action: (id: string, act: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/faculty/assignments/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST', body: JSON.stringify(data) }),
        remove: (id: string) =>
          apiFetch<any>(`/management/faculty/assignments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      },
      substitutions: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/faculty/substitutions${qs ? `?${qs}` : ''}`);
        },
        preview: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/faculty/substitutions/preview', { method: 'POST', body: JSON.stringify(data) }),
        confirm: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/faculty/substitutions/confirm', { method: 'POST', body: JSON.stringify(data) }),
        action: (id: string, act: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/faculty/substitutions/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST', body: JSON.stringify(data) }),
      },
      transfers: {
        list: () => apiFetch<any>('/management/faculty/transfers'),
        preview: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/faculty/transfers/preview', { method: 'POST', body: JSON.stringify(data) }),
        confirm: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/faculty/transfers/confirm', { method: 'POST', body: JSON.stringify(data) }),
      },
      workload: (facultyId: string) =>
        apiFetch<any>(`/management/faculty/${encodeURIComponent(facultyId)}/workload`),
      availability: {
        get: (facultyId: string) => apiFetch<any>(`/management/faculty/${encodeURIComponent(facultyId)}/availability`),
        save: (facultyId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/faculty/${encodeURIComponent(facultyId)}/availability`, { method: 'PUT', body: JSON.stringify(data) }),
      },
      history: (facultyId: string) =>
        apiFetch<any>(`/management/faculty/${encodeURIComponent(facultyId)}/history`),
      importTemplate: () => apiDownload('/management/faculty/import/template', 'smartface_faculty_assignments_template.csv'),
      importPreview: (rows: Record<string, unknown>[]) =>
        apiFetch<any>('/management/faculty/import/preview', { method: 'POST', body: JSON.stringify({ rows }) }),
      importConfirm: (rows: Record<string, unknown>[]) =>
        apiFetch<any>('/management/faculty/import/confirm', { method: 'POST', body: JSON.stringify({ rows }) }),
    },
    timetableV1: {
      dashboard: () => apiFetch<any>('/management/timetable/dashboard'),
      view: (params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).reduce<Record<string, string>>((a, [k, v]) => {
          if (v !== undefined && v !== null && v !== '' && (k === 'q' || v !== 'all')) a[k] = String(v);
          return a;
        }, {})).toString();
        return apiFetch<any>(`/management/timetable/view${qs ? `?${qs}` : ''}`);
      },
      analytics: () => apiFetch<any>('/management/timetable/analytics'),
      availableResources: (params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).reduce<Record<string, string>>((a, [k, v]) => {
          if (v !== undefined && v !== null && v !== '' && v !== 'all') a[k] = String(v);
          return a;
        }, {})).toString();
        return apiFetch<any>(`/management/timetable/resources/available${qs ? `?${qs}` : ''}`);
      },
      roomImpact: (room: string) => apiFetch<any>(`/management/timetable/classrooms/${encodeURIComponent(room)}/impact`),
      conflicts: (params: Record<string, string> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
        return apiFetch<any>(`/management/timetable/conflicts${qs ? `?${qs}` : ''}`);
      },
      slots: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/timetable/slots${qs ? `?${qs}` : ''}`);
        },
        create: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/timetable/slots', { method: 'POST', body: JSON.stringify(data) }),
        update: (id: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/timetable/slots/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
        action: (id: string, act: string) =>
          apiFetch<any>(`/management/timetable/slots/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST' }),
        remove: (id: string) =>
          apiFetch<any>(`/management/timetable/slots/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      },
      constraints: {
        list: () => apiFetch<any>('/management/timetable/constraints'),
        save: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/timetable/constraints', { method: 'POST', body: JSON.stringify(data) }),
      },
      generation: {
        listJobs: () => apiFetch<any>('/management/timetable/generation/jobs'),
        start: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/timetable/generation/jobs', { method: 'POST', body: JSON.stringify(data) }),
        getJob: (jobId: string) =>
          apiFetch<any>(`/management/timetable/generation/jobs/${encodeURIComponent(jobId)}`),
        cancel: (jobId: string) =>
          apiFetch<any>(`/management/timetable/generation/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }),
        selectCandidate: (jobId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/timetable/generation/jobs/${encodeURIComponent(jobId)}/select`, { method: 'POST', body: JSON.stringify(data) }),
      },
      versions: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/timetable/versions${qs ? `?${qs}` : ''}`);
        },
        detail: (id: string) => apiFetch<any>(`/management/timetable/versions/${encodeURIComponent(id)}`),
        create: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/timetable/versions', { method: 'POST', body: JSON.stringify(data) }),
        action: (id: string, act: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/timetable/versions/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, { method: 'POST', body: JSON.stringify(data) }),
        compare: (base_version_id: string, target_version_id: string) =>
          apiFetch<any>('/management/timetable/versions/compare', { method: 'POST', body: JSON.stringify({ base_version_id, target_version_id }) }),
        remove: (id: string) =>
          apiFetch<any>(`/management/timetable/versions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
        addRule: (versionId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/timetable/versions/${encodeURIComponent(versionId)}/rules`, { method: 'POST', body: JSON.stringify(data) }),
      },
      rules: {
        preview: (id: string) => apiFetch<any>(`/management/timetable/rules/${encodeURIComponent(id)}/preview`),
        update: (id: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/timetable/rules/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
        duplicate: (id: string) =>
          apiFetch<any>(`/management/timetable/rules/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
        remove: (id: string) =>
          apiFetch<any>(`/management/timetable/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      },
      exceptions: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/timetable/exceptions${qs ? `?${qs}` : ''}`);
        },
        reschedule: (occId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/timetable/occurrences/${encodeURIComponent(occId)}/reschedule`, { method: 'POST', body: JSON.stringify(data) }),
        cancel: (occId: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/timetable/occurrences/${encodeURIComponent(occId)}/cancel`, { method: 'POST', body: JSON.stringify(data) }),
        restore: (occId: string, data: Record<string, unknown> = {}) =>
          apiFetch<any>(`/management/timetable/occurrences/${encodeURIComponent(occId)}/restore`, { method: 'POST', body: JSON.stringify(data) }),
        substitute: (occId: string, data: Record<string, unknown>) =>
          apiFetch<any>(`/management/timetable/occurrences/${encodeURIComponent(occId)}/substitute`, { method: 'POST', body: JSON.stringify(data) }),
        bulk: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/timetable/occurrences/bulk', { method: 'POST', body: JSON.stringify(data) }),
        makeup: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/timetable/makeup', { method: 'POST', body: JSON.stringify(data) }),
        emergencyClosure: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/timetable/emergency-closure', { method: 'POST', body: JSON.stringify(data) }),
      },
      importTemplate: () => apiDownload('/management/timetable/import/template', 'smartface_timetable_import_template.csv'),
      importPreview: (rows: Record<string, unknown>[]) =>
        apiFetch<any>('/management/timetable/import/preview', { method: 'POST', body: JSON.stringify({ rows }) }),
      importConfirm: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/timetable/import/confirm', { method: 'POST', body: JSON.stringify(data) }),
      exportFile: (format: 'csv' | 'excel' | 'ics' = 'csv', params: Record<string, string> = {}) => {
        const qs = new URLSearchParams({ format, ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) }).toString();
        const ext = format === 'ics' ? 'ics' : format === 'excel' ? 'xls' : 'csv';
        return apiDownload(`/management/timetable/export?${qs}`, `smartface_timetable.${ext}`);
      },
    },
    attendanceV1: {
      dashboard: (params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== 'all').map(([k, v]) => [k, String(v)])).toString();
        return apiFetch<any>(`/management/attendance-center/dashboard${qs ? `?${qs}` : ''}`);
      },
      liveMonitor: (params: Record<string, string> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
        return apiFetch<any>(`/management/attendance-center/live-monitor${qs ? `?${qs}` : ''}`);
      },
      sessions: (params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== 'all').map(([k, v]) => [k, String(v)])).toString();
        return apiFetch<any>(`/management/attendance-center/sessions${qs ? `?${qs}` : ''}`);
      },
      createSession: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/attendance-center/sessions', { method: 'POST', body: JSON.stringify(data) }),
      interveneSession: (id: string, data: { action: string; reason: string; extend_minutes?: number }) =>
        apiFetch<any>(`/management/attendance-center/sessions/${encodeURIComponent(id)}/intervene`, { method: 'POST', body: JSON.stringify(data) }),
      eligibleRoster: (id: string) =>
        apiFetch<any>(`/management/attendance-center/sessions/${encodeURIComponent(id)}/eligible-roster`),
      records: (params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== 'all').map(([k, v]) => [k, String(v)])).toString();
        return apiFetch<any>(`/management/attendance-center/records${qs ? `?${qs}` : ''}`);
      },
      exportRecords: (format: 'csv' | 'excel' = 'csv', params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams({
          format,
          ...Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== 'all').map(([k, v]) => [k, String(v)])),
        }).toString();
        return apiDownload(`/management/attendance-center/records/export?${qs}`, `attendance_records.${format === 'excel' ? 'xls' : 'csv'}`);
      },
      getDraft: (sessionId: string) =>
        apiFetch<any>(`/management/attendance-center/drafts/${encodeURIComponent(sessionId)}`),
      saveDraft: (data: { session_id: string; entries: any[]; batch_reason?: string }) =>
        apiFetch<any>('/management/attendance-center/drafts', { method: 'POST', body: JSON.stringify(data) }),
      previewImpact: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/attendance-center/preview-impact', { method: 'POST', body: JSON.stringify(data) }),
      recordManual: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/attendance-center/manual', { method: 'POST', body: JSON.stringify(data) }),
      recordBulk: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/attendance-center/bulk', { method: 'POST', body: JSON.stringify(data) }),
      correctRecord: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/attendance-center/records/${encodeURIComponent(id)}/correct`, { method: 'POST', body: JSON.stringify(data) }),
      voidRecord: (id: string, data: { reason: string; confirm_finalised_override?: boolean }) =>
        apiFetch<any>(`/management/attendance-center/records/${encodeURIComponent(id)}/void`, { method: 'POST', body: JSON.stringify(data) }),
      shortages: (params: Record<string, string | number> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== 'all').map(([k, v]) => [k, String(v)])).toString();
        return apiFetch<any>(`/management/attendance-center/shortages${qs ? `?${qs}` : ''}`);
      },
      historical: (params: Record<string, string> = {}) => {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
        return apiFetch<any>(`/management/attendance-center/historical${qs ? `?${qs}` : ''}`);
      },
      importPreview: (data: { csv_text: string; default_session_id?: string }) =>
        apiFetch<any>('/management/attendance-center/import/preview', { method: 'POST', body: JSON.stringify(data) }),
      importCommit: (data: { csv_text: string; default_session_id?: string; batch_reason?: string }) =>
        apiFetch<any>('/management/attendance-center/import/commit', { method: 'POST', body: JSON.stringify(data) }),
      scanAnomalies: () =>
        apiFetch<any>('/management/attendance-center/anomalies/scan', { method: 'POST' }),
      anomalies: (status = 'all') =>
        apiFetch<any>(`/management/attendance-center/anomalies?status=${encodeURIComponent(status)}`),
      resolveAnomaly: (id: string, data: { status: string; resolution_note: string }) =>
        apiFetch<any>(`/management/attendance-center/anomalies/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify(data) }),
      scanReconciliation: () =>
        apiFetch<any>('/management/attendance-center/reconciliation/scan', { method: 'POST' }),
      reconciliations: (status = 'all') =>
        apiFetch<any>(`/management/attendance-center/reconciliation?status=${encodeURIComponent(status)}`),
      resolveReconciliation: (id: string, data: Record<string, unknown>) =>
        apiFetch<any>(`/management/attendance-center/reconciliation/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify(data) }),
      finaliseScope: (data: Record<string, unknown>) =>
        apiFetch<any>('/management/attendance-center/finalise', { method: 'POST', body: JSON.stringify(data) }),
      locks: () =>
        apiFetch<any>('/management/attendance-center/locks'),
      reopenLock: (id: string, reason: string) =>
        apiFetch<any>(`/management/attendance-center/locks/${encodeURIComponent(id)}/reopen`, { method: 'POST', body: JSON.stringify({ reason }) }),
    },
    governanceV1: {
      policyRules: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/attendance-governance/policy/rules${qs ? `?${qs}` : ''}`);
        },
        upsert: (data: Record<string, unknown>) =>
          apiFetch<any>('/management/attendance-governance/policy/rules', { method: 'POST', body: JSON.stringify(data) }),
        archive: (id: string) =>
          apiFetch<any>(`/management/attendance-governance/policy/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
        rollback: (version: number, reason: string) =>
          apiFetch<any>(`/management/attendance-governance/policy/rollback/${version}`, { method: 'POST', body: JSON.stringify({ reason }) }),
      },
      leaves: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/attendance-governance/leaves${qs ? `?${qs}` : ''}`);
        },
        bulkAction: (data: { leave_ids: string[]; status: string; remarks?: string }) =>
          apiFetch<any>('/management/attendance-governance/leaves/bulk', { method: 'POST', body: JSON.stringify(data) }),
        syncPreview: (id: string) =>
          apiFetch<any>(`/management/attendance-governance/leaves/${encodeURIComponent(id)}/sync-preview`),
        syncCommit: (id: string, reason?: string) =>
          apiFetch<any>(`/management/attendance-governance/leaves/${encodeURIComponent(id)}/sync-attendance`, { method: 'POST', body: JSON.stringify({ reason }) }),
      },
      disputes: {
        list: (params: Record<string, string> = {}) => {
          const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v && v !== 'all')).toString();
          return apiFetch<any>(`/management/attendance-governance/disputes${qs ? `?${qs}` : ''}`);
        },
        scanSla: () =>
          apiFetch<any>('/management/attendance-governance/disputes/sla-scan', { method: 'POST' }),
        bulkResolve: (data: { dispute_ids: string[]; action: 'approve' | 'reject' | 'escalate'; remarks?: string; confirm_finalised_override?: boolean }) =>
          apiFetch<any>('/management/attendance-governance/disputes/bulk', { method: 'POST', body: JSON.stringify(data) }),
      },
    },
    riskCritical: () => apiFetch<any>('/management/risk/critical'),
    healthScore: () => apiFetch<any>('/management/health-score'),
    principalSummary: () => apiFetch<any>('/management/principal/summary'),
  },
  parent: {
    children: (signal?: AbortSignal) => apiFetch<any[]>('/parent/children', { signal }),
    relationships: (signal?: AbortSignal) => apiFetch<{ relationships: any[] }>('/parent/relationships', { signal }),
    revokeRelationship: (id: string, reason?: string) =>
      apiFetch<{ success: boolean; status: string }>(`/parent/relationships/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    redeemInvitation: (data: { code: string; relationship_type?: string }) =>
      apiFetch<{ success: boolean; message: string; student?: any }>('/parent/invitations/redeem', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    childDashboard: (email: string, signal?: AbortSignal) =>
      apiFetch<any>(`/parent/child/dashboard/${encodeURIComponent(email)}`, { signal }),
    childStats: (email: string, signal?: AbortSignal) =>
      apiFetch<any>(`/parent/child/stats/${encodeURIComponent(email)}`, { signal }),
    childAttendanceLogs: (email: string, params?: Record<string, string | number>, signal?: AbortSignal) => {
      const qs = params
        ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, String(v)])).toString()
        : '';
      return apiFetch<any>(`/parent/child/attendance-logs/${encodeURIComponent(email)}${qs}`, { signal });
    },
    childTimetable: (email: string, signal?: AbortSignal) =>
      apiFetch<any>(`/parent/child/timetable/${encodeURIComponent(email)}`, { signal }),
    childLeaves: (email: string, signal?: AbortSignal) =>
      apiFetch<any[]>(`/parent/child/leaves/${encodeURIComponent(email)}`, { signal }),
    withdrawLeave: (leaveId: string) =>
      apiFetch<{ success: boolean; status: string }>(`/parent/child/leaves/${encodeURIComponent(leaveId)}/withdraw`, {
        method: 'POST',
      }),
    childDisputes: (email: string, signal?: AbortSignal) =>
      apiFetch<{ disputes: any[] }>(`/parent/child/disputes/${encodeURIComponent(email)}`, { signal }),
    submitDispute: (data: {
      student_email: string;
      session_id: string;
      reason: string;
      reason_category?: string;
      requested_status?: string;
      subject?: string;
    }) =>
      apiFetch<{ success: boolean; dispute: any }>('/attendance/disputes', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    contacts: (email: string, signal?: AbortSignal) =>
      apiFetch<{ contacts: any[] }>(`/parent/contacts/${encodeURIComponent(email)}`, { signal }),
    enquiries: (studentEmail?: string, signal?: AbortSignal) => {
      const qs = studentEmail ? `?student_email=${encodeURIComponent(studentEmail)}` : '';
      return apiFetch<{ enquiries: any[] }>(`/parent/enquiries${qs}`, { signal });
    },
    submitEnquiry: (data: { student_email: string; subject: string; category?: string; message: string }) =>
      apiFetch<{ success: boolean; enquiry: any }>('/parent/enquiries', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    profile: (signal?: AbortSignal) => apiFetch<{ profile: any }>('/parent/profile', { signal }),
    updateProfile: (data: Record<string, any>) =>
      apiFetch<{ success: boolean; profile: any }>('/parent/profile', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    submitAbsenceNotice: (data: {
      childEmail: string;
      reason: string;
      date?: string;
      start_date?: string;
      end_date?: string;
      category?: string;
      document_url?: string;
      document_name?: string;
    }) =>
      apiFetch<{ success: boolean; message: string; leave?: any }>('/parent/child/absence-notice', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    linkStudent: (data: {
      invitation_code?: string;
      student_email?: string;
      student_id?: string;
      relationship_type?: string;
    }) =>
      apiFetch<{ success: boolean; status?: string; message: string; student?: any }>('/parent/link-student', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    downloadReport: (email: string, format: 'csv' | 'excel' | 'html', type = 'overall') =>
      apiDownload(`/reports/student/${encodeURIComponent(email)}?format=${format}&type=${type}`, `ward_attendance_${type}.${format === 'excel' ? 'xls' : format}`),
  },
  devices: {
    list: (signal?: AbortSignal) => apiFetch<{ success: boolean; count: number; devices: any[] }>('/sessions/devices', { signal }),
    disconnect: (id: string) =>
      apiFetch<{ success: boolean; message: string }>(`/sessions/devices/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    logoutAll: () =>
      apiFetch<{ success: boolean; message: string; revokedCount: number }>('/sessions/logout-all', {
        method: 'POST',
      }),
  },
  accuracy: {
    metrics: (hours = 168) =>
      apiFetch<{
        success: boolean;
        summary: {
          totalAttempts: number;
          successfulVerifications: number;
          successRate: number;
          overallAccuracy: number;
          estimatedFar: number;
          estimatedFrr: number;
          biometricEngine: string;
        };
        failureBreakdown: Record<string, number>;
        recentFailures: any[];
      }>(`/api/v1/accuracy/metrics?hours=${hours}`),
  },
  superAdmin: {
    colleges: async () => {
      const res = await apiFetch<{ success: boolean; count: number; colleges: any[] }>('/api/v1/super-admin/colleges');
      return {
        ...res,
        colleges: Array.isArray(res?.colleges)
          ? res.colleges.map((c) => ({
            ...c,
            activeStudents: typeof c.activeStudents === 'number'
              ? c.activeStudents
              : (typeof c.studentCount === 'number' ? c.studentCount : 0),
          }))
          : [],
      };
    },
    createCollege: (data: { name: string; code: string; plan?: string; adminEmail?: string }) =>
      apiFetch('/api/v1/super-admin/colleges', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateCollege: (id: string, data: { status?: 'active' | 'inactive'; plan?: string; adminEmail?: string }) =>
      apiFetch(`/api/v1/super-admin/colleges/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    admins: () => apiFetch<{ success: boolean; count: number; admins: any[] }>('/api/v1/super-admin/admins'),
    globalAnalytics: () => apiFetch<{ success: boolean; platform: any }>('/api/v1/super-admin/global-analytics'),
    globalAttendance: () => apiFetch<{ success: boolean; recentScans: any[] }>('/api/v1/super-admin/global-attendance'),
    healthOverview: () => apiFetch<{ success: boolean; services: any }>('/api/v1/super-admin/health-overview'),
    securityDashboard: () => apiFetch<{ success: boolean; recentAlerts: any[]; activeSessionsCount: number }>('/api/v1/super-admin/security-dashboard'),
    config: {
      get: () => apiFetch<{ success: boolean; config: { faceMatchThreshold: number; sessionTimeoutMinutes: number; maxDailyFailedLogins: number; multiTenantMode: boolean } }>('/api/v1/super-admin/config'),
      update: (data: { faceMatchThreshold?: number; sessionTimeoutMinutes?: number; maxDailyFailedLogins?: number; multiTenantMode?: boolean }) =>
        apiFetch<{ success: boolean; message: string; config: any }>('/api/v1/super-admin/config', {
          method: 'PATCH',
          body: JSON.stringify(data),
        }),
    },
  },
  enterprise: {
    billingPlans: () => apiFetch<{ success: boolean; plans: any[] }>('/api/v1/billing/plans'),
    subscription: (collegeCode: string) =>
      apiFetch<{ success: boolean; college: string; collegeCode: string; billingConfigured: boolean; subscription: any }>(
        `/api/v1/billing/subscription?collegeCode=${encodeURIComponent(collegeCode)}`
      ),
    commercialMetrics: () => apiFetch<{ success: boolean; commercialMetrics: any }>('/api/v1/commercial/metrics'),
    commercialPipeline: () => apiFetch<{ success: boolean; pipeline: any }>('/api/v1/commercial/pipeline'),
    customerSuccessOverview: () => apiFetch<{ success: boolean; customerSuccess: any }>('/api/v1/customer-success/overview'),
    logIntervention: (data: { collegeCode: string; interventionType: string; notes: string }) =>
      apiFetch<{ success: boolean; message: string; intervention: any }>('/api/v1/customer-success/intervention', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    sisConnectors: () => apiFetch<{ success: boolean; connectors: any[] }>('/api/v1/sis/connectors'),
    sisConfigure: (data: { collegeCode: string; provider: string; apiUrl?: string; syncEnabled?: boolean; autoSyncFrequencyHours?: number }) =>
      apiFetch<{ success: boolean; message: string; sis_config: any }>('/api/v1/sis/configure', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    sisSync: (data: { collegeCode: string; provider?: string; forceFullSync?: boolean }) =>
      apiFetch<{ success: boolean; message: string; summary: any }>('/api/v1/sis/sync', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    whiteLabelConfig: (collegeCode: string) =>
      apiFetch<{ success: boolean; branding: any }>(`/api/v1/white-label/config/${encodeURIComponent(collegeCode)}`),
    whiteLabelUpdate: (data: { collegeCode: string; portalTitle?: string; primaryColor?: string; accentColor?: string; supportEmail?: string }) =>
      apiFetch<{ success: boolean; message: string; branding: any }>('/api/v1/white-label/config', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    complianceAuditPack: () => apiFetch<{ success: boolean; auditPack: any }>('/api/v1/tender-compliance/audit-pack'),
  },
  notifications: {
    list: (params: { type?: string; unread?: boolean; limit?: number } = {}, signal?: AbortSignal) => {
      const qs = new URLSearchParams();
      if (params.type && params.type !== 'all') qs.set('type', params.type);
      if (params.unread) qs.set('unread', 'true');
      if (params.limit) qs.set('limit', String(params.limit));
      const str = qs.toString();
      return apiFetch<{ notifications: any[]; unread_count: number; preferences: any }>(`/notifications${str ? `?${str}` : ''}`, { signal });
    },
    markRead: (id: string) =>
      apiFetch<{ success: boolean; id: string; is_read: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      }),
    markUnread: (id: string) =>
      apiFetch<{ success: boolean; id: string; is_read: boolean }>(`/notifications/${encodeURIComponent(id)}/unread`, {
        method: 'PATCH',
      }),
    archive: (id: string) =>
      apiFetch<{ success: boolean; id: string; archived: boolean }>(`/notifications/${encodeURIComponent(id)}/archive`, {
        method: 'PATCH',
      }),
    remove: (id: string) =>
      apiFetch<{ success: boolean; id: string; deleted: boolean }>(`/notifications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    markAllRead: () =>
      apiFetch<{ success: boolean; message: string }>('/notifications/read-all', {
        method: 'PATCH',
      }),
  },
};
