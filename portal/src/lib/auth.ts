'use client';

import { UserProfile, UserRole, WorkspaceSummary } from './types';

const TOKEN_KEY = 'sf_token';
const ROLE_KEY = 'sf_role';
const USER_KEY = 'sf_user';
const WORKSPACE_ID_KEY = 'sf_workspace_id';
const WORKSPACE_PENDING_KEY = 'sf_workspace_pending';
const WORKSPACES_KEY = 'sf_workspaces';
const ACTIVE_WORKSPACE_KEY = 'sf_active_workspace';
const ACCOUNT_STATE_KEY = 'sf_account_state';

const VALID_ROLES = new Set<string>([
  'student',
  'teacher',
  'admin',
  'parent',
  'super_admin',
  'hod',
  'principal',
  'management',
  'staff',
]);

export interface AuthSessionExtras {
  workspacePending?: boolean;
  activeWorkspace?: WorkspaceSummary | null;
  workspaces?: WorkspaceSummary[];
  accountState?: string | null;
}

export function setAuthCookies(
  token: string,
  role: UserRole | null,
  user: UserProfile,
  rememberMe = false,
  extras?: AuthSessionExtras
) {
  const secureFlag = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  const maxAge = rememberMe ? 2592000 : 86400;
  const workspacePending = Boolean(extras?.workspacePending || !role);
  const effectiveRole = workspacePending ? '' : (role || '');
  const workspaceId = extras?.activeWorkspace?.id || user.workspace_id || '';
  const accountState = extras?.accountState || '';

  document.cookie = `${TOKEN_KEY}=${token}; path=/; max-age=${maxAge}; SameSite=Lax${secureFlag}`;
  if (effectiveRole) {
    document.cookie = `${ROLE_KEY}=${effectiveRole}; path=/; max-age=${maxAge}; SameSite=Lax${secureFlag}`;
  } else {
    document.cookie = `${ROLE_KEY}=; path=/; max-age=0`;
  }
  if (workspacePending) {
    document.cookie = `${WORKSPACE_PENDING_KEY}=1; path=/; max-age=${maxAge}; SameSite=Lax${secureFlag}`;
  } else {
    document.cookie = `${WORKSPACE_PENDING_KEY}=; path=/; max-age=0`;
  }
  if (workspaceId) {
    document.cookie = `${WORKSPACE_ID_KEY}=${encodeURIComponent(workspaceId)}; path=/; max-age=${maxAge}; SameSite=Lax${secureFlag}`;
  } else {
    document.cookie = `${WORKSPACE_ID_KEY}=; path=/; max-age=0`;
  }
  if (accountState) {
    document.cookie = `${ACCOUNT_STATE_KEY}=${encodeURIComponent(accountState)}; path=/; max-age=${maxAge}; SameSite=Lax${secureFlag}`;
  } else {
    document.cookie = `${ACCOUNT_STATE_KEY}=; path=/; max-age=0`;
  }

  document.cookie = `${USER_KEY}=${encodeURIComponent(JSON.stringify(user))}; path=/; max-age=${maxAge}; SameSite=Lax${secureFlag}`;
  localStorage.setItem(TOKEN_KEY, token);
  if (effectiveRole) localStorage.setItem(ROLE_KEY, effectiveRole);
  else localStorage.removeItem(ROLE_KEY);
  localStorage.setItem(USER_KEY, JSON.stringify(user));

  if (workspacePending) localStorage.setItem(WORKSPACE_PENDING_KEY, '1');
  else localStorage.removeItem(WORKSPACE_PENDING_KEY);

  if (workspaceId) localStorage.setItem(WORKSPACE_ID_KEY, workspaceId);
  else localStorage.removeItem(WORKSPACE_ID_KEY);

  if (extras?.activeWorkspace) {
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, JSON.stringify(extras.activeWorkspace));
  } else if (extras && extras.activeWorkspace === null) {
    localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
  }
  if (extras?.workspaces) {
    localStorage.setItem(WORKSPACES_KEY, JSON.stringify(extras.workspaces));
  }
  if (accountState) localStorage.setItem(ACCOUNT_STATE_KEY, accountState);
  else if (extras && extras.accountState === null) localStorage.removeItem(ACCOUNT_STATE_KEY);
}

export function getSafeRedirectPath(from: string | null | undefined, fallback: string): string {
  if (!from || typeof from !== 'string') return fallback;
  const trimmed = from.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'https://smartface.local';
    const resolved = new URL(trimmed, base);
    if (resolved.origin !== base) return fallback;
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}

export function isValidUserRole(role: string | null | undefined): role is UserRole {
  return Boolean(role && VALID_ROLES.has(role));
}

export function clearAuth() {
  [
    TOKEN_KEY,
    ROLE_KEY,
    USER_KEY,
    WORKSPACE_ID_KEY,
    WORKSPACE_PENDING_KEY,
    WORKSPACES_KEY,
    ACTIVE_WORKSPACE_KEY,
    ACCOUNT_STATE_KEY,
  ].forEach((k) => {
    document.cookie = `${k}=; path=/; max-age=0`;
    localStorage.removeItem(k);
  });
}

export function getToken(): string | null {
  if (typeof document === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getRole(): UserRole | null {
  if (typeof document === 'undefined') return null;
  const r = localStorage.getItem(ROLE_KEY);
  return (r as UserRole) || null;
}

export function getWorkspaceId(): string | null {
  if (typeof document === 'undefined') return null;
  return localStorage.getItem(WORKSPACE_ID_KEY);
}

export function getStoredWorkspaces(): WorkspaceSummary[] {
  if (typeof document === 'undefined') return [];
  try {
    const raw = localStorage.getItem(WORKSPACES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getStoredActiveWorkspace(): WorkspaceSummary | null {
  if (typeof document === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    return raw ? (JSON.parse(raw) as WorkspaceSummary) : null;
  } catch {
    return null;
  }
}

export function getStoredUser(): UserProfile | null {
  if (typeof document === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function isTokenExpired(token: string | null): boolean {
  if (!token) return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const pad = '='.repeat((4 - (parts[1].length % 4)) % 4);
    const b64 = (parts[1] + pad).replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64)) as { exp?: number };
    if (typeof payload.exp === 'number' && Date.now() >= payload.exp * 1000) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function isAuthenticated(): boolean {
  const token = getToken();
  return Boolean(token && !isTokenExpired(token));
}

export function decodeTokenRole(): UserRole | null {
  const token = getToken();
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return (payload.role as UserRole) || null;
  } catch {
    return null;
  }
}

export function getRoleRedirectPath(role: UserRole | string | null | undefined): string {
  const normalized = typeof role === 'string' ? role.toLowerCase() : '';
  if (normalized === 'super_admin') return '/admin/super-admin';
  if (normalized === 'hod' || normalized === 'principal' || normalized === 'management') return '/admin';
  if (normalized === 'staff') return '/student';
  return isValidUserRole(normalized) ? `/${normalized}` : '/auth/select-workspace';
}
