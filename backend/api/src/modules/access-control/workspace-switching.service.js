'use strict';

const crypto = require('crypto');
const User = require('../../models/User');
const UserSession = require('../../models/UserSession');
const AuthService = require('../../services/authService');
const TotpService = require('../../services/totpService');
const { resolveUserWorkspaces, sanitizeWorkspaceForClient } = require('./workspace-resolution.service');

const STEP_UP_FRESHNESS_MS = 30 * 60 * 1000; // 30 minutes for switching into privileged workspaces

async function verifyMfaFactor(user, code, { allowRecovery = false } = {}) {
  if (!code || typeof code !== 'string' || !user?.mfa?.totp_secret_encrypted) {
    return false;
  }
  const cleanCode = code.trim();
  const secret = TotpService.decryptSecret(user.mfa.totp_secret_encrypted);
  if (TotpService.verifyTotp(secret, cleanCode)) {
    return true;
  }
  if (!allowRecovery) return false;
  const codeHash = TotpService.hashRecoveryCode(cleanCode);
  const consumed = await User.findOneAndUpdate(
    { _id: user._id, 'mfa.recovery_code_hashes': codeHash },
    { $pull: { 'mfa.recovery_code_hashes': codeHash } }
  );
  return Boolean(consumed);
}

function isStepUpRequired({ user, session, targetWorkspace, mode }) {
  if (!targetWorkspace) return false;
  const mfaEnabled = Boolean(user?.mfa?.enabled);
  const sessionMfaVerified = Boolean(session?.mfa_verified);

  if (mfaEnabled && !sessionMfaVerified) {
    return true;
  }

  if (mode === 'switch' && targetWorkspace.requires_mfa && mfaEnabled) {
    const verifiedAt = session?.mfa_verified_at ? new Date(session.mfa_verified_at).getTime() : 0;
    if (!verifiedAt || (Date.now() - verifiedAt) > STEP_UP_FRESHNESS_MS) {
      return true;
    }
  }

  return false;
}

async function selectOrSwitchWorkspace({
  user,
  session,
  targetWorkspaceId,
  rememberWorkspace,
  mfaCode = '',
  req,
  res,
  mode = 'select',
  sessionService,
  logSecurityEvent,
}) {
  if (!user) {
    return { status: 404, body: { detail: 'User not found.' } };
  }
  if (user.account_status && user.account_status !== 'active') {
    return { status: 403, body: { detail: 'Your account is inactive or suspended.' } };
  }

  const resolved = await resolveUserWorkspaces(user);
  const target = resolved.workspaces.find((w) => w.id === targetWorkspaceId);

  if (!target) {
    if (logSecurityEvent) {
      await logSecurityEvent(
        user.email,
        session?.active_role || user.role || 'unknown',
        'WORKSPACE_ACCESS_DENIED',
        {
          previous_workspace: session?.workspace_id || null,
          requested_workspace: targetWorkspaceId,
          reason: 'unauthorized_or_inactive_workspace',
          result: 'denied',
        },
        req
      );
    }
    return {
      status: 403,
      body: {
        detail: 'Forbidden: You are not authorised to access the requested workspace.',
        code: 'WORKSPACE_ACCESS_DENIED',
      },
    };
  }

  // Mandatory MFA enrollment check when switching into or selecting privileged workspaces
  const requiresEnrolledMfa = target.requires_mfa && (mode === 'switch' || resolved.workspaces.length > 1);
  if (requiresEnrolledMfa && !user.mfa?.enabled) {
    if (logSecurityEvent) {
      await logSecurityEvent(
        user.email,
        session?.active_role || user.role,
        'WORKSPACE_ACCESS_DENIED',
        {
          previous_workspace: session?.workspace_id || null,
          requested_workspace: target.id,
          reason: 'mfa_enrollment_required',
          result: 'denied',
        },
        req
      );
    }
    return {
      status: 403,
      body: {
        detail: 'Multi-factor authentication must be enabled before accessing this privileged workspace.',
        code: 'MFA_ENROLLMENT_REQUIRED',
        mfa_enrollment_required: true,
        target_workspace_id: target.id,
      },
    };
  }

  let mfaVerifiedNow = Boolean(session?.mfa_verified);
  let mfaVerifiedAt = session?.mfa_verified_at || null;

  if (isStepUpRequired({ user, session, targetWorkspace: target, mode })) {
    if (mfaCode) {
      const ok = await verifyMfaFactor(user, mfaCode, { allowRecovery: mode === 'select' });
      if (!ok) {
        if (logSecurityEvent) {
          await logSecurityEvent(
            user.email,
            target.role,
            'MFA_CHALLENGE_FAILED',
            { requested_workspace: target.id, mode, result: 'denied' },
            req
          );
        }
        return {
          status: 401,
          body: {
            detail: 'Invalid authenticator verification code.',
            code: 'INVALID_MFA_CODE',
          },
        };
      }
      mfaVerifiedNow = true;
      mfaVerifiedAt = new Date();
      if (logSecurityEvent) {
        await logSecurityEvent(
          user.email,
          target.role,
          'MFA_STEP_UP_VERIFIED',
          { requested_workspace: target.id, mode, result: 'success' },
          req
        );
      }
    } else {
      const stepUpToken = AuthService.createAccessToken(
        {
          purpose: 'workspace_step_up',
          sub: user.email.toLowerCase(),
          session_id: session?._id?.toString() || null,
          target_workspace_id: target.id,
          remember_workspace: typeof rememberWorkspace === 'boolean' ? rememberWorkspace : undefined,
          mfa_pending: true,
        },
        5
      );
      return {
        status: 403,
        body: {
          success: false,
          detail: 'Additional verification is required before entering this workspace.',
          code: 'MFA_STEP_UP_REQUIRED',
          step_up_required: true,
          mfa_required: true,
          mfa_token: stepUpToken,
          target_workspace_id: target.id,
        },
      };
    }
  }

  const previousWorkspaceId = session?.workspace_id || null;
  const accessToken = AuthService.createAccessToken({
    sub: user.email.toLowerCase(),
    role: target.role,
    college_id: target.institution?.id || null,
    workspace_id: target.id,
    mfa_verified: mfaVerifiedNow,
  });
  const tokenHash = crypto.createHash('sha256').update(accessToken).digest('hex');

  const rememberSession = Boolean(session?.remember_me);
  let refreshToken;

  if (session && session._id) {
    const newRefreshToken = crypto.randomBytes(32).toString('hex');
    const newRefreshHash = crypto.createHash('sha256').update(newRefreshToken).digest('hex');
    const prevTokenHash = session.tokenHash;
    if (process.env.NODE_ENV === 'test' && prevTokenHash) {
      if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
      global._revokedTestTokens.add(prevTokenHash);
    }

    await UserSession.updateOne(
      { _id: session._id },
      {
        $set: {
          tokenHash,
          refreshTokenHash: newRefreshHash,
          college_id: target.institution?.id || undefined,
          workspace_id: target.id,
          active_role: target.role,
          membership_id: target.membership_id,
          workspace_pending: false,
          mfa_verified: mfaVerifiedNow,
          mfa_verified_at: mfaVerifiedAt,
          auth_assurance: mfaVerifiedNow ? 'mfa' : (session.auth_assurance || 'password'),
          lastActive: new Date(),
        },
      }
    );
    refreshToken = newRefreshToken;
  } else {
    refreshToken = await sessionService.registerSession(
      user.email.toLowerCase(),
      accessToken,
      req,
      rememberSession,
      mode === 'switch' ? 'workspace_switch' : 'workspace_select',
      target.institution?.id || null,
      {
        workspaceId: target.id,
        activeRole: target.role,
        membershipId: target.membership_id,
        workspacePending: false,
        mfaVerified: mfaVerifiedNow,
        mfaVerifiedAt,
      }
    );
  }

  // Persist optional remembered workspace preference only (never global role/college mutation across concurrent sessions!)
  if (rememberWorkspace === true) {
    await User.updateOne(
      { _id: user._id },
      { $set: { last_workspace_id: target.id, remember_workspace_enabled: true } }
    ).catch(() => {});
  } else if (rememberWorkspace === false) {
    await User.updateOne(
      { _id: user._id },
      { $set: { remember_workspace_enabled: false } }
    ).catch(() => {});
  }

  const auditAction = mode === 'switch' ? 'WORKSPACE_SWITCHED' : 'WORKSPACE_SELECTED';
  if (logSecurityEvent) {
    await logSecurityEvent(
      user.email,
      target.role,
      auditAction,
      {
        previous_workspace: previousWorkspaceId,
        requested_workspace: target.id,
        college_id: target.institution?.id || null,
        result: 'success',
      },
      req
    );
  }

  const responseUser = {
    ...user,
    role: target.role,
    college_id: target.institution?.id || null,
    college: target.institution?.name || user.college || null,
    department: target.department || user.department || null,
    campus: target.campus || user.campus || null,
    last_workspace_id: rememberWorkspace === true ? target.id : user.last_workspace_id,
  };

  const authBody = sessionService.formatAuthResponse(
    responseUser,
    accessToken,
    refreshToken,
    mode === 'switch' ? 'Workspace switched' : 'Workspace selected',
    req,
    res,
    rememberSession,
    {
      activeWorkspace: sanitizeWorkspaceForClient(target),
      workspaces: resolved.workspaces.map(sanitizeWorkspaceForClient),
      requiresWorkspaceSelection: false,
      workspacePending: false,
      lastWorkspaceId: rememberWorkspace === true ? target.id : resolved.lastWorkspaceId,
    }
  );

  return { status: 200, body: authBody };
}

module.exports = {
  STEP_UP_FRESHNESS_MS,
  verifyMfaFactor,
  isStepUpRequired,
  selectOrSwitchWorkspace,
};
