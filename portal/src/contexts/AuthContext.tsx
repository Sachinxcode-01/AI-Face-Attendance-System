'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { UserProfile, UserRole, WorkspaceSummary } from '@/lib/types';
import {
  setAuthCookies,
  clearAuth,
  getStoredUser,
  getRole,
  getToken,
  getStoredActiveWorkspace,
  getStoredWorkspaces,
  isAuthenticated,
  getRoleRedirectPath,
} from '@/lib/auth';
import { api, ApiError, resolveMediaUrl } from '@/lib/api';
import { queryClient } from '@/core/query/queryClient';

export interface WorkspaceActionResult {
  success: boolean;
  role?: UserRole | null;
  requiresWorkspaceSelection?: boolean;
  workspacePending?: boolean;
  accountState?: string;
  stepUpRequired?: boolean;
  mfaEnrollmentRequired?: boolean;
  mfaToken?: string;
  targetWorkspaceId?: string;
  error?: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  role: UserRole | null;
  authed: boolean;
  loading: boolean;
  activeWorkspace: WorkspaceSummary | null;
  workspaces: WorkspaceSummary[];
  workspacePending: boolean;
  requiresWorkspaceSelection: boolean;
  accountState: string | null;
  lastWorkspaceId: string | null;
  login: (role: UserRole, turnstileToken?: string) => Promise<{ success: boolean; role?: UserRole; error?: string }>;
  loginWithCredentials: (
    email: string,
    password: string,
    rememberMe?: boolean,
    turnstileToken?: string,
    useLastWorkspace?: boolean
  ) => Promise<{
    success: boolean;
    role?: UserRole | null;
    mfaRequired?: boolean;
    mfaToken?: string;
    requiresWorkspaceSelection?: boolean;
    workspacePending?: boolean;
    accountState?: string;
    error?: string;
  }>;
  loginWithToken: (data: any, options?: { redirect?: boolean; rememberMe?: boolean }) => void;
  selectWorkspace: (
    workspaceId: string,
    rememberWorkspace?: boolean,
    mfaCode?: string
  ) => Promise<WorkspaceActionResult>;
  switchWorkspace: (
    workspaceId: string,
    rememberWorkspace?: boolean,
    mfaCode?: string
  ) => Promise<WorkspaceActionResult>;
  completeStepUpMfa: (data: {
    mfaToken?: string;
    targetWorkspaceId?: string;
    code: string;
    rememberWorkspace?: boolean;
  }) => Promise<WorkspaceActionResult>;
  register: (data: {
    email: string;
    password: string;
    full_name: string;
    role?: UserRole;
    confirm_password?: string;
    invitation_code?: string;
    terms_accepted?: boolean;
    privacy_acknowledged?: boolean;
    turnstileToken?: string;
  }) => Promise<{ success: boolean; hasToken?: boolean; error?: string }>;
  updateUser: (partial: Partial<UserProfile>) => void;
  refreshProfile: () => Promise<void>;
  refreshWorkspaces: () => Promise<WorkspaceSummary[]>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_SYNC_CHANNEL = 'sf_auth_sync';

function broadcastAuthSync(type: 'workspace_changed' | 'logout', workspaceId?: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      ch.postMessage({ type, workspaceId: workspaceId || null, ts: Date.now() });
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel unavailability
  }
}

function mapApiUserToProfile(raw: any, fallbackRole: UserRole | null = null): UserProfile {
  const rawUser = raw?.data?.user || raw || {};
  const rawRole = raw?.role ?? rawUser?.role ?? fallbackRole;
  const userRole = rawRole ? (String(rawRole).toLowerCase() as UserRole) : null;
  const photo = resolveMediaUrl(raw?.profilePhotoUrl || raw?.avatar_url || raw?.avatar || rawUser?.profilePhotoUrl || '');
  return {
    id: raw?.id || raw?._id || raw?.user_id || rawUser?.id || '',
    name: raw?.full_name || raw?.name || rawUser?.name || (raw?.email ? raw.email.split('@')[0] : 'User'),
    email: raw?.email || rawUser?.email || '',
    role: userRole,
    avatar: photo,
    department: raw?.department || undefined,
    rollNo: raw?.roll_number || raw?.student_id || raw?.usn || undefined,
    student_id: raw?.student_id || undefined,
    roll_number: raw?.roll_number || undefined,
    usn: raw?.usn || undefined,
    course: raw?.course || undefined,
    semester: raw?.semester || undefined,
    section: raw?.section || undefined,
    college: raw?.college || raw?.active_workspace?.institution?.name || undefined,
    college_id: raw?.college_id ?? raw?.active_workspace?.institution?.id ?? null,
    workspace_id: raw?.active_workspace?.id ?? raw?.workspace_id ?? rawUser?.workspace_id ?? null,
    academic_year: raw?.academic_year || undefined,
    email_verified: Boolean(raw?.email_verified ?? rawUser?.email_verified),
    mfa_enabled: Boolean(raw?.mfa_enabled ?? rawUser?.mfa_enabled),
    mfa_enrollment_required: Boolean(raw?.mfa_enrollment_required ?? rawUser?.mfa_enrollment_required),
    biometric_registered: Boolean(raw?.biometric_registered),
    setup_completed: Boolean(raw?.setup_completed),
    phone: raw?.phone || undefined,
    dob: raw?.dob || undefined,
    gender: raw?.gender || undefined,
    address: raw?.address || undefined,
    language_preference: raw?.language_preference || undefined,
    theme_preference: raw?.theme_preference || undefined,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [authed, setAuthed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceSummary | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [workspacePending, setWorkspacePending] = useState(false);
  const [requiresWorkspaceSelection, setRequiresWorkspaceSelection] = useState(false);
  const [accountState, setAccountState] = useState<string | null>(null);
  const [lastWorkspaceId, setLastWorkspaceId] = useState<string | null>(null);
  const router = useRouter();

  const clearClientCaches = useCallback(async () => {
    await queryClient.cancelQueries().catch(() => { });
    queryClient.clear();
  }, []);

  const applyAuthSession = useCallback(
    async (
      payload: any,
      { rememberMe = false, redirect = false }: { rememberMe?: boolean; redirect?: boolean } = {}
    ) => {
      const token = payload?.access_token;
      if (!token) return;

      const list: WorkspaceSummary[] = Array.isArray(payload?.workspaces) ? payload.workspaces : [];
      const activeWs: WorkspaceSummary | null = payload?.active_workspace || null;
      const isPending = Boolean(payload?.workspace_pending || payload?.requires_workspace_selection || (!activeWs && !payload?.role));
      const needsSelect = Boolean(payload?.requires_workspace_selection || (isPending && list.length > 1));
      const stateStr: string | null = payload?.account_state || (list.length === 0 && isPending ? 'no_active_workspace' : 'active');
      const resolvedRole: UserRole | null = isPending ? null : ((activeWs?.role || payload?.role || 'student')?.toLowerCase() as UserRole);
      const profile = mapApiUserToProfile(payload, resolvedRole);

      await clearClientCaches();

      setAuthCookies(token, resolvedRole, profile, rememberMe, {
        workspacePending: isPending,
        activeWorkspace: activeWs,
        workspaces: list,
        accountState: stateStr,
      });

      setUser(profile);
      setRole(resolvedRole);
      setAuthed(true);
      setActiveWorkspace(activeWs);
      setWorkspaces(list);
      setWorkspacePending(isPending);
      setRequiresWorkspaceSelection(needsSelect);
      setAccountState(stateStr);
      if (payload?.last_workspace_id !== undefined) {
        setLastWorkspaceId(payload.last_workspace_id);
      }

      broadcastAuthSync('workspace_changed', activeWs?.id || null);

      if (redirect) {
        if (needsSelect) {
          router.push('/auth/select-workspace');
        } else if (isPending && list.length === 0) {
          router.push('/auth/pending-access');
        } else {
          router.push(activeWs?.portal_path || getRoleRedirectPath(resolvedRole));
        }
      }
    },
    [clearClientCaches, router]
  );

  const refreshProfile = useCallback(async () => {
    if (!isAuthenticated()) return;
    try {
      const data = await api.auth.profile();
      if (data && data.email) {
        const list: WorkspaceSummary[] = Array.isArray(data.workspaces) ? data.workspaces : [];
        const activeWs: WorkspaceSummary | null = data.active_workspace || null;
        const isPending = Boolean(data.workspace_pending);
        const needsSelect = Boolean(data.requires_workspace_selection || (isPending && list.length > 1));
        const currentRole: UserRole | null = isPending
          ? null
          : ((activeWs?.role || data.role || getRole() || 'student')?.toLowerCase() as UserRole);
        const profile = mapApiUserToProfile(data, currentRole);
        const token = getToken();
        if (token) {
          setAuthCookies(token, currentRole, profile, false, {
            workspacePending: isPending,
            activeWorkspace: activeWs,
            workspaces: list,
            accountState: data.account_state || null,
          });
        }
        setUser(profile);
        setRole(currentRole);
        setActiveWorkspace(activeWs);
        setWorkspaces(list);
        setWorkspacePending(isPending);
        setRequiresWorkspaceSelection(needsSelect);
        setAccountState(data.account_state || null);
        if (data.last_workspace_id !== undefined) {
          setLastWorkspaceId(data.last_workspace_id);
        }
      }
    } catch {
      /* keep stored user when offline or transient failure */
    }
  }, []);

  const refreshWorkspaces = useCallback(async (): Promise<WorkspaceSummary[]> => {
    if (!isAuthenticated()) return [];
    const data = await api.auth.workspaces();
    const list: WorkspaceSummary[] = Array.isArray(data?.workspaces) ? data.workspaces : [];
    setWorkspaces(list);
    setActiveWorkspace(data?.active_workspace || null);
    setWorkspacePending(Boolean(data?.workspace_pending));
    setRequiresWorkspaceSelection(Boolean(data?.requires_workspace_selection));
    setAccountState(data?.account_state || null);
    setLastWorkspaceId(data?.last_workspace_id || null);
    return list;
  }, []);

  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      const isAuthed = isAuthenticated();
      if (!isAuthed) {
        // Attempt silent httpOnly cookie refresh before declaring unauthenticated
        try {
          const refreshed = await api.auth.refreshSession();
          if (mounted && refreshed?.access_token) {
            localStorage.setItem('sf_token', refreshed.access_token);
            await refreshProfile();
            if (mounted) {
              setAuthed(true);
              setLoading(false);
            }
            return;
          }
        } catch {
          // no active refresh cookie
        }
        if (mounted) {
          if (getToken()) clearAuth();
          setUser(null);
          setRole(null);
          setAuthed(false);
          setActiveWorkspace(null);
          setWorkspaces([]);
          setWorkspacePending(false);
          setRequiresWorkspaceSelection(false);
          setLoading(false);
        }
        return;
      }

      const stored = getStoredUser();
      const r = getRole();
      const storedWs = getStoredActiveWorkspace();
      const storedList = getStoredWorkspaces();
      const pendingFlag = typeof localStorage !== 'undefined' && localStorage.getItem('sf_workspace_pending') === '1';

      if (mounted) {
        setUser(stored);
        setRole(r);
        setAuthed(true);
        setActiveWorkspace(storedWs);
        setWorkspaces(storedList);
        setWorkspacePending(pendingFlag);
        setRequiresWorkspaceSelection(pendingFlag && storedList.length > 1);
        setAccountState(typeof localStorage !== 'undefined' ? localStorage.getItem('sf_account_state') : null);
        setLoading(false);
      }
      refreshProfile();
    }
    bootstrap();
    return () => {
      mounted = false;
    };
  }, [refreshProfile]);

  // Cross-tab workspace & logout synchronization
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleSync = async (type: string) => {
      if (type === 'logout') {
        await clearClientCaches();
        setUser(null);
        setRole(null);
        setAuthed(false);
        setActiveWorkspace(null);
        setWorkspaces([]);
        setWorkspacePending(false);
        setRequiresWorkspaceSelection(false);
        router.replace('/auth/login');
      } else if (type === 'workspace_changed') {
        await clearClientCaches();
        const stored = getStoredUser();
        const r = getRole();
        const storedWs = getStoredActiveWorkspace();
        const storedList = getStoredWorkspaces();
        const pendingFlag = localStorage.getItem('sf_workspace_pending') === '1';
        setUser(stored);
        setRole(r);
        setActiveWorkspace(storedWs);
        setWorkspaces(storedList);
        setWorkspacePending(pendingFlag);
        setRequiresWorkspaceSelection(pendingFlag && storedList.length > 1);
      }
    };

    let ch: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      ch = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      ch.onmessage = (evt) => {
        if (evt?.data?.type) handleSync(evt.data.type);
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'sf_token' && !e.newValue) {
        handleSync('logout');
      } else if (e.key === 'sf_workspace_id') {
        handleSync('workspace_changed');
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      ch?.close();
      window.removeEventListener('storage', onStorage);
    };
  }, [clearClientCaches, router]);

  const updateUser = useCallback((partial: Partial<UserProfile>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const merged = { ...prev, ...partial };
      const token = getToken();
      if (token) {
        setAuthCookies(token, merged.role, merged);
      }
      return merged;
    });
  }, []);

  const login = useCallback(
    async (
      selectedRole: UserRole,
      turnstileToken?: string
    ): Promise<{ success: boolean; role?: UserRole; error?: string }> => {
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/v1/demo-env/launch-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            environmentId: 'sfit',
            role: selectedRole,
            ...(turnstileToken ? { 'cf-turnstile-response': turnstileToken } : {}),
          }),
          signal: AbortSignal.timeout(10000),
        });
        const data = await res.json().catch(() => null);
        const token = data?.access_token || data?.token || data?.demoSession?.token;
        if (res.ok && data && token) {
          const persona = data.persona || data.demoSession?.persona || {};
          const apiUser = data.data?.user || {};
          const userRole = ((data.role || persona.role || apiUser.role)?.toLowerCase() as UserRole) || selectedRole;
          await applyAuthSession(
            {
              ...data,
              access_token: token,
              role: userRole,
              email: data.email || persona.email || apiUser.email,
              full_name: data.full_name || data.name || persona.name || apiUser.name,
              profilePhotoUrl: data.profilePhotoUrl || persona.profilePhotoUrl || apiUser.profilePhotoUrl,
              avatar_url: data.avatar_url || persona.profilePhotoUrl || apiUser.avatar_url,
            },
            { redirect: true }
          );
          return { success: true, role: userRole };
        }
        return {
          success: false,
          error: data?.detail || data?.message || 'Demo login is currently unavailable.',
        };
      } catch {
        return {
          success: false,
          error: 'Unable to reach demo authentication service. Please sign in with credentials.',
        };
      }
    },
    [applyAuthSession]
  );

  const loginWithCredentials = useCallback(
    async (
      email: string,
      password: string,
      rememberMe = false,
      turnstileToken?: string,
      useLastWorkspace = false
    ) => {
      const normalized = email.trim().toLowerCase();

      try {
        const data = await api.auth.login(normalized, password, rememberMe, turnstileToken, useLastWorkspace);
        if (data && data.mfa_required && data.mfa_token) {
          return { success: false, mfaRequired: true, mfaToken: data.mfa_token };
        }
        if (data && data.access_token) {
          await applyAuthSession(
            { ...data, email: data.email || normalized, full_name: data.full_name || email.split('@')[0] },
            { rememberMe, redirect: false }
          );
          return {
            success: true,
            role: data.role ? (String(data.role).toLowerCase() as UserRole) : null,
            requiresWorkspaceSelection: Boolean(data.requires_workspace_selection),
            workspacePending: Boolean(data.workspace_pending),
            accountState: data.account_state || 'active',
          };
        }
        return { success: false, error: 'Unable to sign in. Check your credentials and try again.' };
      } catch (err: unknown) {
        const apiErr = err instanceof ApiError ? err : null;
        const msg = apiErr ? apiErr.message : 'Unable to sign in. Check your credentials and try again.';
        const errState = typeof apiErr?.data?.account_state === 'string' ? apiErr.data.account_state : undefined;
        return { success: false, accountState: errState, error: msg };
      }
    },
    [applyAuthSession]
  );

  const selectOrSwitchInternal = useCallback(
    async (
      mode: 'select' | 'switch',
      workspaceId: string,
      rememberWorkspace?: boolean,
      mfaCode?: string
    ): Promise<WorkspaceActionResult> => {
      try {
        const data = mode === 'switch'
          ? await api.auth.switchWorkspace(workspaceId, rememberWorkspace, mfaCode)
          : await api.auth.selectWorkspace(workspaceId, rememberWorkspace, mfaCode);
        if (data?.access_token) {
          await applyAuthSession(data, { redirect: false });
          return {
            success: true,
            role: (data.role?.toLowerCase() as UserRole) || null,
            requiresWorkspaceSelection: false,
            workspacePending: false,
          };
        }
        return { success: false, error: 'Unable to switch workspace.' };
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          if (err.code === 'MFA_STEP_UP_REQUIRED' || err.data?.step_up_required) {
            return {
              success: false,
              stepUpRequired: true,
              mfaToken: String(err.data?.mfa_token || ''),
              targetWorkspaceId: String(err.data?.target_workspace_id || workspaceId),
              error: err.message,
            };
          }
          if (err.code === 'MFA_ENROLLMENT_REQUIRED' || err.data?.mfa_enrollment_required) {
            return {
              success: false,
              mfaEnrollmentRequired: true,
              targetWorkspaceId: workspaceId,
              error: err.message,
            };
          }
          return { success: false, error: err.message };
        }
        return { success: false, error: 'Unable to complete workspace switch.' };
      }
    },
    [applyAuthSession]
  );

  const selectWorkspace = useCallback(
    (workspaceId: string, rememberWorkspace?: boolean, mfaCode?: string) =>
      selectOrSwitchInternal('select', workspaceId, rememberWorkspace, mfaCode),
    [selectOrSwitchInternal]
  );

  const switchWorkspace = useCallback(
    (workspaceId: string, rememberWorkspace?: boolean, mfaCode?: string) =>
      selectOrSwitchInternal('switch', workspaceId, rememberWorkspace, mfaCode),
    [selectOrSwitchInternal]
  );

  const completeStepUpMfa = useCallback(
    async (data: {
      mfaToken?: string;
      targetWorkspaceId?: string;
      code: string;
      rememberWorkspace?: boolean;
    }): Promise<WorkspaceActionResult> => {
      try {
        const res = await api.auth.mfaStepUp({
          mfa_token: data.mfaToken,
          target_workspace_id: data.targetWorkspaceId,
          code: data.code,
          remember_workspace: data.rememberWorkspace,
        });
        if (res?.access_token) {
          await applyAuthSession(res, { redirect: false });
          return { success: true, role: (res.role?.toLowerCase() as UserRole) || null };
        }
        return { success: Boolean(res?.success), error: res?.message };
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof ApiError ? err.message : 'Verification failed.',
        };
      }
    },
    [applyAuthSession]
  );

  const register = useCallback(
    async (regData: {
      email: string;
      password: string;
      full_name: string;
      role?: UserRole;
      confirm_password?: string;
      invitation_code?: string;
      terms_accepted?: boolean;
      privacy_acknowledged?: boolean;
      turnstileToken?: string;
    }): Promise<{ success: boolean; hasToken?: boolean; error?: string }> => {
      try {
        const { turnstileToken, ...rest } = regData;
        const data = await api.auth.register({
          ...rest,
          role: rest.role || 'student',
          ...(turnstileToken ? { 'cf-turnstile-response': turnstileToken } : {}),
        });
        if (data && data.access_token) {
          await applyAuthSession(
            { ...data, email: data.email || regData.email, full_name: data.full_name || regData.full_name },
            { redirect: false }
          );
          return { success: true, hasToken: true };
        }
        return { success: true, hasToken: false };
      } catch (err: unknown) {
        const msg = err instanceof ApiError ? err.message : 'Registration failed. Please try again.';
        return { success: false, error: msg };
      }
    },
    [applyAuthSession]
  );

  const loginWithToken = useCallback(
    (tokenData: any, options: { redirect?: boolean; rememberMe?: boolean } = { redirect: true }) => {
      void applyAuthSession(tokenData, {
        redirect: options.redirect !== false,
        rememberMe: Boolean(options.rememberMe),
      });
    },
    [applyAuthSession]
  );

  const logout = useCallback(() => {
    api.auth.logout().catch(() => { });
    clearAuth();
    queryClient.cancelQueries().catch(() => { });
    queryClient.clear();
    setUser(null);
    setRole(null);
    setAuthed(false);
    setActiveWorkspace(null);
    setWorkspaces([]);
    setWorkspacePending(false);
    setRequiresWorkspaceSelection(false);
    setAccountState(null);
    broadcastAuthSync('logout', null);
    router.push('/auth/login');
  }, [router]);

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        authed,
        loading,
        activeWorkspace,
        workspaces,
        workspacePending,
        requiresWorkspaceSelection,
        accountState,
        lastWorkspaceId,
        login,
        loginWithCredentials,
        loginWithToken,
        selectWorkspace,
        switchWorkspace,
        completeStepUpMfa,
        register,
        updateUser,
        refreshProfile,
        refreshWorkspaces,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      user: null,
      role: null,
      authed: false,
      loading: true,
      activeWorkspace: null,
      workspaces: [],
      workspacePending: false,
      requiresWorkspaceSelection: false,
      accountState: null,
      lastWorkspaceId: null,
      login: async () => ({ success: false }),
      loginWithCredentials: async () => ({ success: false }),
      loginWithToken: () => { },
      selectWorkspace: async () => ({ success: false }),
      switchWorkspace: async () => ({ success: false }),
      completeStepUpMfa: async () => ({ success: false }),
      register: async () => ({ success: false }),
      updateUser: () => { },
      refreshProfile: async () => { },
      refreshWorkspaces: async () => [],
      logout: () => { },
    };
  }
  return ctx;
}
