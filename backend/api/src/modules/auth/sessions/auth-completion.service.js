'use strict';

const AuthService = require('../../../services/authService');
const EmailService = require('../../../services/emailService');
const User = require('../../../models/User');
const UserSession = require('../../../models/UserSession');
const { trackJob } = require('../../../utils/jobTracker');
const {
  resolveUserWorkspaces,
  sanitizeWorkspaceForClient,
} = require('../../access-control');
const sessionService = require('./session.service');

/**
 * Shared post-identity-verification completion handler across password, OTP, MFA, OAuth, and invitation flows.
 * Resolves all authorised workspaces and either:
 *  - Issues an MFA challenge when MFA is enabled and not yet verified,
 *  - Issues a pre-workspace session when 0 or >1 workspaces apply, or
 *  - Automatically binds the session to the single eligible workspace.
 */
async function completeAuthenticatedSignIn({
  user,
  authMethod = 'password',
  rememberMe = false,
  mfaVerified = false,
  requestedRole = null,
  requestedWorkspaceId = null,
  useLastWorkspace = false,
  extraUserUpdates = null,
  message = 'Login successful',
  req,
  res,
  logSecurityEvent = null,
}) {
  const cleanEmail = String(user.email || '').trim().toLowerCase();
  const resolved = await resolveUserWorkspaces(user);

  if (user.mfa && user.mfa.enabled && !mfaVerified) {
    const fallbackRole = resolved.workspaces[0]?.role || String(user.role || 'student').toLowerCase();
    const mfaToken = AuthService.createAccessToken(
      {
        sub: cleanEmail,
        role: fallbackRole,
        mfa_pending: true,
        remember_me: Boolean(rememberMe),
        auth_method: authMethod,
        requested_role: requestedRole || undefined,
        requested_workspace_id: requestedWorkspaceId || undefined,
        use_last_workspace: Boolean(useLastWorkspace),
      },
      5
    );
    return {
      status: 200,
      mfaRequired: true,
      mfaToken,
      body: {
        success: true,
        mfa_required: true,
        mfa_token: mfaToken,
        message: 'Additional verification is required.',
      },
    };
  }

  const sanitizedWorkspaces = resolved.workspaces.map(sanitizeWorkspaceForClient);

  // Zero active workspaces -> issue pre-workspace session with pending access state (never grants role APIs)
  if (resolved.workspaces.length === 0) {
    const token = AuthService.createAccessToken({
      sub: cleanEmail,
      workspace_pending: true,
      mfa_verified: Boolean(mfaVerified),
    });
    const refreshToken = await sessionService.registerSession(
      cleanEmail,
      token,
      req,
      Boolean(rememberMe),
      authMethod,
      null,
      {
        workspacePending: true,
        mfaVerified: Boolean(mfaVerified),
        authAssurance: mfaVerified ? 'mfa' : authMethod,
      }
    );
    if (logSecurityEvent) {
      await logSecurityEvent(
        cleanEmail,
        user.role || 'unknown',
        'LOGIN_EVENT',
        { method: authMethod, workspace_pending: true, account_state: resolved.accountState },
        req
      );
    }
    return {
      status: 200,
      mfaRequired: false,
      userEmail: cleanEmail,
      accessToken: token,
      refreshToken,
      body: sessionService.formatAuthResponse(
        user,
        token,
        refreshToken,
        'Account verified, institutional workspace pending',
        req,
        res,
        Boolean(rememberMe),
        {
          activeWorkspace: null,
          workspaces: [],
          requiresWorkspaceSelection: false,
          workspacePending: true,
          accountState: resolved.accountState,
          lastWorkspaceId: null,
        }
      ),
    };
  }

  // Pick a concrete workspace when explicitly requested, single-workspace, or opted-in remembered workspace
  let selected = null;
  if (requestedWorkspaceId) {
    selected = resolved.workspaces.find((w) => w.id === requestedWorkspaceId) || null;
    if (!selected) {
      return {
        status: 403,
        mfaRequired: false,
        body: { detail: 'Requested workspace is not authorised for this account.' },
      };
    }
  } else if (requestedRole) {
    const cleanReqRole = String(requestedRole).trim().toLowerCase();
    selected = resolved.workspaces.find((w) => w.role === cleanReqRole) || null;
    if (!selected) {
      return {
        status: 403,
        mfaRequired: false,
        body: { detail: 'Requested role is not authorized for this account.' },
      };
    }
  } else if (resolved.workspaces.length === 1) {
    selected = resolved.workspaces[0];
  } else if (useLastWorkspace && user.remember_workspace_enabled !== false && resolved.lastWorkspaceId) {
    const remembered = resolved.workspaces.find((w) => w.id === resolved.lastWorkspaceId) || null;
    if (remembered && (!remembered.requires_mfa || mfaVerified)) {
      selected = remembered;
    }
  }

  // Enforce privileged MFA enrollment when a multi-workspace login targets a privileged workspace directly
  if (resolved.workspaces.length > 1 && selected && selected.requires_mfa && !user.mfa?.enabled) {
    return {
      status: 403,
      mfaRequired: false,
      body: {
        detail: 'Multi-factor authentication must be enabled before accessing this privileged workspace.',
        code: 'MFA_ENROLLMENT_REQUIRED',
        mfa_enrollment_required: true,
        target_workspace_id: selected.id,
      },
    };
  }

  // Multiple active workspaces -> issue pre-workspace session & return workspace selector payload
  if (!selected) {
    const token = AuthService.createAccessToken({
      sub: cleanEmail,
      workspace_pending: true,
      mfa_verified: Boolean(mfaVerified),
    });
    const refreshToken = await sessionService.registerSession(
      cleanEmail,
      token,
      req,
      Boolean(rememberMe),
      authMethod,
      null,
      {
        workspacePending: true,
        mfaVerified: Boolean(mfaVerified),
        authAssurance: mfaVerified ? 'mfa' : authMethod,
      }
    );
    if (logSecurityEvent) {
      await logSecurityEvent(
        cleanEmail,
        user.role || 'unknown',
        'LOGIN_EVENT',
        { method: authMethod, workspace_pending: true, workspaces_count: resolved.workspaces.length },
        req
      );
    }
    return {
      status: 200,
      mfaRequired: false,
      userEmail: cleanEmail,
      accessToken: token,
      refreshToken,
      body: sessionService.formatAuthResponse(
        user,
        token,
        refreshToken,
        'Choose your workspace to continue',
        req,
        res,
        Boolean(rememberMe),
        {
          activeWorkspace: null,
          workspaces: sanitizedWorkspaces,
          requiresWorkspaceSelection: true,
          workspacePending: true,
          accountState: 'active',
          lastWorkspaceId: resolved.lastWorkspaceId,
        }
      ),
    };
  }

  // Single / auto-selected workspace
  const userAgent = req?.headers?.['user-agent'] || 'Unknown Device';
  const token = AuthService.createAccessToken({
    sub: cleanEmail,
    role: selected.role,
    college_id: selected.institution?.id || null,
    workspace_id: selected.id,
    mfa_verified: Boolean(mfaVerified),
  });

  const checkKnownDevice = authMethod === 'password'
    ? Promise.resolve()
        .then(() => UserSession.exists({ userId: cleanEmail, device: userAgent }))
        .catch(() => true)
    : Promise.resolve(true);

  const [knownDevice, refreshToken] = await Promise.all([
    checkKnownDevice,
    sessionService.registerSession(
      cleanEmail,
      token,
      req,
      Boolean(rememberMe),
      authMethod,
      selected.institution?.id || null,
      {
        workspaceId: selected.id,
        activeRole: selected.role,
        membershipId: selected.membership_id,
        workspacePending: false,
        mfaVerified: Boolean(mfaVerified),
        authAssurance: mfaVerified ? 'mfa' : authMethod,
      }
    ),
  ]);

  if (!knownDevice && authMethod === 'password') {
    trackJob(
      EmailService.sendNewDeviceLoginAlert(cleanEmail, userAgent, req?.ip || '127.0.0.1', new Date().toISOString()).catch(console.error)
    );
  }

  await User.updateOne(
    { _id: user._id },
    { $set: { ...(extraUserUpdates || {}), last_login_at: new Date(), last_workspace_id: selected.id } }
  ).catch(() => {});

  if (logSecurityEvent) {
    await logSecurityEvent(
      cleanEmail,
      selected.role,
      'LOGIN_EVENT',
      {
        method: authMethod,
        device: userAgent,
        workspace_id: selected.id,
        college_id: selected.institution?.id || null,
      },
      req
    );
  }

  const responseUser = {
    ...user,
    role: selected.role,
    college_id: selected.institution?.id || null,
    college: selected.institution?.name || user.college || null,
    department: selected.department || user.department || null,
    campus: selected.campus || user.campus || null,
  };

  return {
    status: 200,
    mfaRequired: false,
    userEmail: cleanEmail,
    accessToken: token,
    refreshToken,
    body: sessionService.formatAuthResponse(
      responseUser,
      token,
      refreshToken,
      message,
      req,
      res,
      Boolean(rememberMe),
      {
        activeWorkspace: sanitizeWorkspaceForClient(selected),
        workspaces: sanitizedWorkspaces,
        requiresWorkspaceSelection: false,
        workspacePending: false,
        accountState: 'active',
        lastWorkspaceId: selected.id,
      }
    ),
  };
}

module.exports = {
  completeAuthenticatedSignIn,
};
