const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const crypto = require('crypto');
const sharp = require('sharp');

const User = require('../models/User');
const College = require('../models/College');
const Otp = require('../models/Otp');
const UserSession = require('../models/UserSession');
const Invitation = require('../models/Invitation');
const AuthService = require('../services/authService');
const EmailService = require('../services/emailService');
const SmsService = require('../services/smsService');
const TotpService = require('../services/totpService');
const {
  loginService,
  loginPolicy,
  registrationController,
  registrationPolicy,
  googleController,
  githubController,
  linkedinController,
  oauthLinkService,
  sessionService,
  authCompletionService,
  otpService,
  authPolicy,
  googleProvider,
  githubProvider,
  linkedinProvider,
  forgotPasswordController,
  forgotPasswordSchema,
  resetPasswordController,
  resetPasswordSchema: moduleResetPasswordSchema,
  verificationController,
  verificationSendSchema,
  verificationVerifySchema,
} = require('../modules/auth');
const {
  resolveUserWorkspaces,
  sanitizeWorkspaceForClient,
  selectOrSwitchWorkspace,
  verifyMfaFactor,
} = require('../modules/access-control');
const { authenticate, authenticateAllowPreWorkspace, requireRole } = require('../middleware/auth');
const { resolveAdminTenant, buildTenantUserFilter, isSameTenant } = require('../utils/tenantScope');
const { trackJob } = require('../utils/jobTracker');
const reportInternalError = require('../utils/httpError');
const { limitRegister, limitOtpSend, limitForgotPassword, limitResetPassword, limitOtpVerify, limitLoginPassword, limitChangePassword } = require('../middleware/rateLimiter');
const { verifyTurnstile } = require('../middleware/turnstile');
const validate = require('../middleware/validate');
const {
  registerSchema,
  loginPasswordSchema,
  googleLoginSchema,
  githubLoginSchema,
  linkedinLoginSchema,
  otpSendSchema,
  otpVerifySchema,
  resetPasswordSchema,
  changePasswordSchema,
  mfaCodeSchema,
  mfaDisableSchema,
  invitationCreateSchema,
  invitationAcceptSchema,
  switchInstitutionSchema,
  workspaceSelectSchema,
  mfaStepUpSchema,
} = require('../schemas/validationSchemas');
const BiometricProfile = require('../models/BiometricProfile');
const faceAiService = require('../services/faceAiService');

const AttendanceAuditLog = require('../models/AttendanceAuditLog');
const SystemAuditLog = require('../models/SystemAuditLog');

const {
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
  readCookie,
  readRefreshCookie,
  clearRefreshCookie,
  formatAuthResponse,
  registerSession,
  revokeAllUserSessions,
  rotateRefreshToken,
} = sessionService;
const {
  PUBLIC_SELF_REGISTER_ROLES,
  timingSafeEqualStr,
  validatePasswordPolicy,
  resolveSafePortalRedirect,
} = authPolicy;
const {
  OAUTH_STATE_COOKIE,
  signOAuthStateCookie,
  verifyOAuthStateCookie,
  resolveGoogleRedirectUri,
  verifyGoogleIdToken,
} = googleProvider;
const {
  resolveGithubRedirectUri,
  exchangeGithubCodeForUser,
} = githubProvider;
const {
  resolveLinkedinRedirectUri,
  exchangeLinkedinCodeForUser,
} = linkedinProvider;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function logSecurityEvent(email, role, action, details, req) {
  try {
    const ip = req ? (req.ip || req.headers?.['x-forwarded-for'] || '127.0.0.1') : '127.0.0.1';
    const collegeId = details?.college_id || req?.userCollegeId || null;
    const requestId = req?.id || req?.headers?.['x-request-id'] || null;
    const hasLiveDb = Boolean(require('mongoose').connection.client);
    const writes = [
      AttendanceAuditLog.create({
        actor_email: email,
        college_id: collegeId || undefined,
        role: role || 'unknown',
        action,
        request_id: requestId || undefined,
        details,
        ip_address: ip,
      }).catch((err) => console.error('AttendanceAuditLog error:', err.message)),
    ];
    if (hasLiveDb || SystemAuditLog.create !== require('mongoose').Model.create) {
      writes.push(
        SystemAuditLog.create({
          actor_email: email || 'system',
          role: role || 'unknown',
          action,
          module: 'AUTH',
          details: { ...(details || {}), college_id: collegeId, request_id: requestId },
          ip_address: ip,
          user_agent: req?.headers?.['user-agent'] || 'unknown',
        }).catch(() => null)
      );
    }
    await Promise.all(writes);
  } catch (err) {
    console.error("Audit log error:", err);
  }
}

// Configure Multer for temp/avatar storage
const avatarsDir = path.join(__dirname, '../../../data/avatars');
fs.mkdirSync(avatarsDir, { recursive: true });

const memoryAvatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
    if (allowedTypes.includes(file.mimetype.toLowerCase()) || allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, and WebP images are accepted.'));
    }
  }
});
const avatarUpload = memoryAvatarUpload;

const datasetDir = path.join(__dirname, '../../../data/dataset');
fs.mkdirSync(datasetDir, { recursive: true });

const datasetStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    try {
      const email = String(req.query.student_email || '').trim().toLowerCase();
      if (!email) return cb(new Error('student_email is required'));
      const student = await User.findOne({ email, role: 'student' });
      if (!student) return cb(new Error('Student not found'));
      const tenant = await resolveAdminTenant(req);
      if (!isSameTenant(tenant, student)) return cb(new Error('Forbidden: cross-institution upload denied'));
      const safeId = String(student._id).replace(/[^a-zA-Z0-9_-]/g, '');
      const studentFolder = path.resolve(datasetDir, safeId);
      const rootDir = path.resolve(datasetDir);
      if (!studentFolder.startsWith(rootDir + path.sep)) return cb(new Error('Invalid upload path'));
      fs.mkdirSync(studentFolder, { recursive: true });
      cb(null, studentFolder);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png'].includes(ext) ? ext : '.jpg';
    cb(null, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  }
});

const datasetUpload = multer({
  storage: datasetStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedExts = ['.jpg', '.jpeg', '.png'];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(allowedExts.includes(ext) ? null : new Error('Only JPEG or PNG images are allowed'), allowedExts.includes(ext));
  }
});

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

// ─── GET /auth/config (public capability flags, zero secrets) ─────
router.get('/config', (_req, res) => {
  const turnstileSecret = String(process.env.TURNSTILE_SECRET || '').trim();
  const turnstileHostnames = String(process.env.TURNSTILE_HOSTNAMES || '').trim();
  const turnstileSitekey = String(
    process.env.TURNSTILE_SITEKEY || process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY || ''
  ).trim();
  const turnstileEnabled = Boolean(turnstileSecret && turnstileHostnames);
  return res.json({
    turnstile: {
      enabled: turnstileEnabled,
      sitekey: turnstileEnabled ? turnstileSitekey : '',
    },
    providers: {
      password: true,
      email_otp: true,
      google: googleProvider.isGoogleWebConfigured(),
      github: githubProvider.isGithubWebConfigured(),
      linkedin: linkedinProvider.isLinkedinWebConfigured(),
      google_token: googleProvider.isGoogleConfigured(),
    },
  });
});

// ─── POST /auth/register (and /auth/mobile/register) ───────────────
router.post('/register', limitRegister, verifyTurnstile('signup'), validate(registerSchema), registrationPolicy.authorizeRegistrationRequest, registrationController.register);
router.post('/mobile/register', limitRegister, verifyTurnstile('signup'), validate(registerSchema), registrationPolicy.authorizeRegistrationRequest, registrationController.register);

// ─── POST /auth/login-otp/send ─────────────────────────────────────
    router.post('/login-otp/send', limitOtpSend, validate(verificationSendSchema), verificationController.sendLoginOtp);

// ─── POST /auth/login-otp/verify ──────────────────────────────────
    router.post('/login-otp/verify', limitOtpVerify, validate(verificationVerifySchema), verificationController.createVerifyLoginOtpHandler(logSecurityEvent));

// ─── POST /auth/login-password (and /auth/mobile/login-password) ──
async function handlePasswordLogin(req, res) {
  try {
    const result = await loginService.signInWithPassword(
      {
        email: req.body.email,
        password: req.body.password,
        rememberMe: Boolean(req.body.remember_me),
        requestedRole: req.body.role || null,
        requestedWorkspaceId: req.body.workspace_id || null,
        useLastWorkspace: Boolean(req.body.use_last_workspace),
      },
      req,
      res,
      logSecurityEvent
    );
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error("[Auth] Login error:", error);
    res.status(500).json({ detail: 'Unable to complete login.' });
  }
}

router.post(['/login-password', '/login'], limitLoginPassword, verifyTurnstile('login'), validate(loginPasswordSchema), handlePasswordLogin);
router.post('/mobile/login-password', limitLoginPassword, verifyTurnstile('login'), validate(loginPasswordSchema), handlePasswordLogin);

// ─── Google OAuth / OIDC ─────────────────────────────────────────
router.get('/google', googleController.initiateGoogleAuth);
router.get('/google/callback', googleController.createGoogleCallbackHandler(logSecurityEvent));
router.post('/google', limitLoginPassword, validate(googleLoginSchema), googleController.createGoogleTokenLoginHandler(logSecurityEvent));

// ─── GitHub OAuth ────────────────────────────────────────────────
router.get('/github', githubController.initiateGithubAuth);
router.get('/github/callback', githubController.createGithubCallbackHandler(logSecurityEvent, escapeHtml));
router.post('/github', limitLoginPassword, validate(githubLoginSchema), githubController.createGithubTokenLoginHandler(logSecurityEvent));

// ─── LinkedIn OAuth / OIDC ────────────────────────────────────────
router.get('/linkedin', linkedinController.initiateLinkedinAuth);
router.get('/linkedin/callback', linkedinController.createLinkedinCallbackHandler(logSecurityEvent));
router.post('/linkedin', limitLoginPassword, validate(linkedinLoginSchema), linkedinController.createLinkedinTokenLoginHandler(logSecurityEvent));

// ─── Single-Use Web OAuth Handoff Exchange ────────────────────────
router.post('/oauth/exchange', limitOtpVerify, async (req, res) => {
  try {
    const handoffToken = typeof req.body?.handoff_token === 'string' ? req.body.handoff_token.trim() : '';
    if (!handoffToken) {
      return res.status(400).json({ detail: 'handoff_token is required.' });
    }
    const result = await oauthLinkService.exchangeOAuthHandoff({ handoffToken, req, res });
    return res.status(result.status).json(result.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/forgot-password ──────────────────────────────────
router.post('/forgot-password', limitForgotPassword, validate(forgotPasswordSchema), forgotPasswordController.handleForgotPassword);

// ─── POST /auth/reset-password ────────────────────────────────────
router.post('/reset-password', limitResetPassword, validate(moduleResetPasswordSchema), resetPasswordController.createResetPasswordHandler(logSecurityEvent));

// ─── POST /auth/change-password ───────────────────────────────────
router.post('/change-password', authenticate, limitChangePassword, validate(changePasswordSchema), async (req, res) => {
  try {
    const { current_password, new_password } = req.body;
    const user = await User.findOne({ email: req.userEmail });
    if (!user || !user.password) {
      return res.status(404).json({ detail: "User account or password not found." });
    }

    const isMatch = await AuthService.verifyPassword(current_password, user.password);
    if (!isMatch) {
      return res.status(400).json({ detail: "Current password is incorrect." });
    }

    const pwError = validatePasswordPolicy(new_password, req.userEmail);
    if (pwError) {
      return res.status(400).json({ detail: pwError });
    }

    const hashedPassword = await AuthService.hashPassword(new_password);
    const now = new Date();
    await User.updateOne({ email: req.userEmail }, { $set: { password: hashedPassword, password_changed_at: now } });

    // Revoke all other active sessions for this user
    const rawAuth = req.headers['authorization'] || '';
    const currentToken = rawAuth.split(' ')[1] || '';
    const currentTokenHash = currentToken ? crypto.createHash('sha256').update(currentToken).digest('hex') : null;
    const otherSessions = await UserSession.find({
      userId: req.userEmail,
      ...(currentTokenHash ? { tokenHash: { $ne: currentTokenHash } } : {})
    }).select('tokenHash').lean();
    if (process.env.NODE_ENV === 'test') {
      if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
      for (const s of otherSessions) {
        if (s.tokenHash) global._revokedTestTokens.add(s.tokenHash);
      }
    }
    await UserSession.deleteMany({
      userId: req.userEmail,
      ...(currentTokenHash ? { tokenHash: { $ne: currentTokenHash } } : {})
    });

    await logSecurityEvent(req.userEmail, user.role, 'PASSWORD_CHANGED', { status: 'success', other_sessions_revoked: otherSessions.length }, req);

    res.json({ success: true, message: "Password updated successfully" });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.get(['/profile', '/me'], authenticateAllowPreWorkspace, async (req, res) => {
  try {
    let user = null;
    try {
      if (require('mongoose').connection.readyState === 1) {
        user = await User.findOne({ email: req.userEmail }).lean();
      }
    } catch (_) { }

    if (!user) {
      return res.status(404).json({ detail: "User not found" });
    }

    const resolved = await resolveUserWorkspaces(user);
    const sanitizedWorkspaces = resolved.workspaces.map(sanitizeWorkspaceForClient);
    const activeWorkspace = !req.isPreWorkspace
      ? (resolved.workspaces.find((w) => w.id === req.userWorkspaceId)
        || resolved.workspaces.find((w) => w.role === req.userRole && (!req.userCollegeId || w.institution?.id === req.userCollegeId))
        || resolved.workspaces[0]
        || null)
      : null;

    user.id = user._id.toString();
    delete user._id;
    delete user.password;
    if (user.mfa) {
      user.mfa = { enabled: Boolean(user.mfa.enabled), enrolled_at: user.mfa.enrolled_at || null };
    }

    const photoUrl = user.profilePhotoUrl || user.avatar_url || null;
    user.profilePhotoUrl = photoUrl;
    user.avatar_url = photoUrl;

    const effectiveRole = req.isPreWorkspace ? null : (activeWorkspace?.role || req.userRole || user.role);
    const effectiveCollegeId = req.isPreWorkspace ? null : (activeWorkspace?.institution?.id ?? req.userCollegeId ?? user.college_id ?? null);
    const effectiveCollegeName = activeWorkspace?.institution?.name || user.college || null;
    const wizardCompleted = user.setup_completed || user.biometric_registered || false;
    const mfaEnabled = Boolean(user.mfa?.enabled);

    res.json({
      success: true,
      message: "Profile retrieved successfully",
      profilePhotoUrl: photoUrl,
      avatar_url: photoUrl,
      ...user,
      role: effectiveRole,
      college_id: effectiveCollegeId,
      college: effectiveCollegeName,
      mfa_enabled: mfaEnabled,
      workspace_pending: Boolean(req.isPreWorkspace),
      requires_workspace_selection: Boolean(req.isPreWorkspace && resolved.workspaces.length > 1),
      account_state: resolved.accountState,
      last_workspace_id: resolved.lastWorkspaceId,
      active_workspace: activeWorkspace ? sanitizeWorkspaceForClient(activeWorkspace) : null,
      workspaces: sanitizedWorkspaces,
      data: {
        user: {
          id: user.id,
          name: user.full_name,
          email: user.email,
          role: effectiveRole,
          college_id: effectiveCollegeId,
          workspace_id: activeWorkspace?.id || null,
          mfa_enabled: mfaEnabled,
          profilePhotoUrl: photoUrl,
          avatar_url: photoUrl,
          introCompleted: true,
          wizardCompleted: wizardCompleted
        }
      }
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/update-profile ────────────────────────────────────
router.post('/update-profile', authenticate, async (req, res) => {
  try {
    const role = (req.userRole || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'super_admin';

    // Institution-controlled identifiers, roles, and academic assignments cannot be edited by students
    const studentEditableKeys = new Set([
      'full_name', 'phone', 'dob', 'gender', 'address',
      'parent_details', 'language_preference', 'theme_preference',
      'workspace_preferences', 'setup_completed', 'profilePhotoUrl', 'avatar_url'
    ]);
    const teacherEditableKeys = new Set([
      ...studentEditableKeys,
      'designation', 'specialization', 'qualification', 'experience'
    ]);
    const adminEditableKeys = new Set([
      ...teacherEditableKeys,
      'department', 'college', 'semester', 'student_id', 'employee_id',
      'usn', 'course', 'section', 'roll_number', 'linked_children'
    ]);
    const allowedSet = isAdmin
      ? adminEditableKeys
      : (role === 'teacher' ? teacherEditableKeys : studentEditableKeys);

    const updateFields = {};
    for (const key of Object.keys(req.body || {})) {
      if (!allowedSet.has(key)) continue;
      const val = req.body[key];
      if (val === undefined || val === null) continue;
      if (key === 'full_name') {
        if (typeof val !== 'string' || val.trim().length < 1 || val.trim().length > 120) {
          return res.status(400).json({ detail: 'Full name must be between 1 and 120 characters.' });
        }
        updateFields.full_name = val.trim();
      } else if (key === 'phone') {
        if (typeof val !== 'string' || val.length > 30) {
          return res.status(400).json({ detail: 'Phone number must be at most 30 characters.' });
        }
        updateFields.phone = val.trim();
      } else if (key === 'profilePhotoUrl' || key === 'avatar_url') {
        if (typeof val !== 'string' || (!val.startsWith('/static/') && !/^https:\/\//i.test(val))) {
          return res.status(400).json({ detail: 'Invalid avatar URL.' });
        }
        updateFields[key] = val;
      } else if (key === 'workspace_preferences' && val && typeof val === 'object' && !Array.isArray(val)) {
        const wp = {};
        if (val.reduced_motion !== undefined) wp['workspace_preferences.reduced_motion'] = Boolean(val.reduced_motion);
        if (typeof val.default_academic_view === 'string' && ['dashboard', 'attendance', 'timetable', 'analytics', 'subjects'].includes(val.default_academic_view)) {
          wp['workspace_preferences.default_academic_view'] = val.default_academic_view;
        }
        if (typeof val.timetable_view === 'string' && ['day', 'week'].includes(val.timetable_view)) {
          wp['workspace_preferences.timetable_view'] = val.timetable_view;
        }
        if (typeof val.preferred_report_format === 'string' && ['csv', 'excel', 'html'].includes(val.preferred_report_format)) {
          wp['workspace_preferences.preferred_report_format'] = val.preferred_report_format;
        }
        if (val.compact_density !== undefined) wp['workspace_preferences.compact_density'] = Boolean(val.compact_density);
        Object.assign(updateFields, wp);
      } else if (typeof val === 'string') {
        updateFields[key] = val.trim().slice(0, 500);
      } else {
        updateFields[key] = val;
      }
    }

    if (!isAdmin && role === 'parent' && req.body.linked_children !== undefined) {
      updateFields.linked_children = req.body.linked_children;
    }

    if (updateFields.profilePhotoUrl && !updateFields.avatar_url) {
      updateFields.avatar_url = updateFields.profilePhotoUrl;
    } else if (updateFields.avatar_url && !updateFields.profilePhotoUrl) {
      updateFields.profilePhotoUrl = updateFields.avatar_url;
    }

    if (Object.keys(updateFields).length > 0) {
      await User.updateOne({ email: req.userEmail }, { $set: updateFields });
      await logSecurityEvent(req.userEmail, req.userRole, 'PROFILE_UPDATED', { fields: Object.keys(updateFields) }, req);
    }

    const updated = await User.findOne({ email: req.userEmail }, '-password').lean();
    res.json({ success: true, message: "Profile updated successfully", user: updated });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── PATCH /auth/notification-preferences ─────────────────────────────
router.patch('/notification-preferences', authenticate, async (req, res) => {
  try {
    const { email, push, in_app, shortage_alerts, reminder_minutes_before, quiet_hours } = req.body || {};
    const updateFields = {};
    if (email !== undefined) updateFields['notification_preferences.email'] = Boolean(email);
    if (push !== undefined) updateFields['notification_preferences.push'] = Boolean(push);
    if (in_app !== undefined) updateFields['notification_preferences.in_app'] = Boolean(in_app);
    if (shortage_alerts !== undefined) updateFields['notification_preferences.shortage_alerts'] = Boolean(shortage_alerts);
    if (reminder_minutes_before !== undefined) {
      const mins = Number(reminder_minutes_before);
      if (!Number.isFinite(mins) || mins < 5 || mins > 120) {
        return res.status(400).json({ detail: 'Reminder lead time must be between 5 and 120 minutes.' });
      }
      updateFields['notification_preferences.reminder_minutes_before'] = Math.round(mins);
    }
    if (quiet_hours && typeof quiet_hours === 'object') {
      if (quiet_hours.enabled !== undefined) updateFields['notification_preferences.quiet_hours.enabled'] = Boolean(quiet_hours.enabled);
      if (typeof quiet_hours.start === 'string' && /^\d{2}:\d{2}$/.test(quiet_hours.start)) {
        updateFields['notification_preferences.quiet_hours.start'] = quiet_hours.start;
      }
      if (typeof quiet_hours.end === 'string' && /^\d{2}:\d{2}$/.test(quiet_hours.end)) {
        updateFields['notification_preferences.quiet_hours.end'] = quiet_hours.end;
      }
    }

    await User.updateOne({ email: req.userEmail }, { $set: updateFields });
    const updated = await User.findOne({ email: req.userEmail }, 'notification_preferences').lean();
    res.json({ success: true, message: "Notification preferences updated successfully", notification_preferences: updated?.notification_preferences });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── GET /auth/biometric-status ───────────────────────────────────
router.get('/biometric-status', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase().trim();
    const [user, profile] = await Promise.all([
      User.findOne({ email }, 'biometric_registered privacy_preferences').lean(),
      BiometricProfile.findOne({ user_email: email }, '-embedding').lean()
    ]);

    res.json({
      success: true,
      enrolled: Boolean(user?.biometric_registered || profile),
      biometric_registered: Boolean(user?.biometric_registered || profile),
      consent_given: Boolean(profile?.consent_given ?? user?.privacy_preferences?.biometric_consent),
      consent_timestamp: profile?.consent_timestamp || user?.privacy_preferences?.consent_updated_at || null,
      vector_version: profile?.vector_version || null,
      updated_at: profile?.updated_at || null
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/register-biometric ─────────────────────────────────
router.post('/register-biometric', authenticate, memoryUpload.single('image'), async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail });
    if (!user) {
      return res.status(404).json({ detail: "User not found" });
    }

    const consentRaw = req.body?.consent_given;
    const consentGiven = consentRaw === true || consentRaw === 'true' || consentRaw === undefined;
    if (!consentGiven) {
      return res.status(400).json({ detail: "Explicit biometric consent is required before enrollment." });
    }

    let enrolledSuccessfully = false;
    let imageBuffer = null;

    if (req.file && req.file.buffer) {
      imageBuffer = req.file.buffer;
    } else if (req.body && req.body.image_base64) {
      imageBuffer = Buffer.from(req.body.image_base64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    }

    if (!imageBuffer) {
      return res.status(400).json({ detail: "Face image is required for biometric registration." });
    }

    const enrollRes = await faceAiService.enrollFace(imageBuffer, req.userEmail);
    if (!enrollRes.success || !enrollRes.embedding) {
      return res.status(enrollRes.status || 400).json({ detail: enrollRes.message || "Face enrollment failed" });
    }

    await BiometricProfile.findOneAndUpdate(
      { user_email: req.userEmail.toLowerCase().trim() },
      {
        user_email: req.userEmail.toLowerCase().trim(),
        user_id: user._id,
        embedding: enrollRes.embedding,
        consent_given: true,
        consent_timestamp: new Date(),
        updated_at: new Date()
      },
      { upsert: true, new: true }
    );
    enrolledSuccessfully = true;

    await User.updateOne(
      { email: req.userEmail },
      {
        $set: {
          biometric_registered: true,
          'privacy_preferences.biometric_consent': true,
          'privacy_preferences.consent_updated_at': new Date()
        }
      }
    );
    await logSecurityEvent(req.userEmail, user.role, 'BIOMETRIC_ENROLLED', { enrolled: enrolledSuccessfully }, req);
    res.json({
      success: true,
      message: "Biometric registration successful",
      enrolled: enrolledSuccessfully
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── DELETE /auth/biometric ─────────────────────────────────────────
router.delete('/biometric', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase().trim();
    await Promise.all([
      BiometricProfile.deleteOne({ user_email: email }),
      User.updateOne(
        { email },
        {
          $set: {
            biometric_registered: false,
            'privacy_preferences.biometric_consent': false,
            'privacy_preferences.consent_updated_at': new Date()
          }
        }
      )
    ]);
    await logSecurityEvent(email, req.userRole, 'BIOMETRIC_DELETED', { self_requested: true }, req);
    res.json({ success: true, message: 'Biometric template and consent withdrawn successfully.' });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── GET /auth/privacy/export ──────────────────────────────────────
router.get('/privacy/export', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase().trim();
    const Attendance = require('../models/Attendance');
    const Leave = require('../models/Leave');
    const AttendanceDispute = require('../models/AttendanceDispute');

    const [user, bio, attendanceCount, leaves, disputes] = await Promise.all([
      User.findOne({ email }, '-password').lean(),
      BiometricProfile.findOne({ user_email: email }, '-embedding').lean(),
      Attendance.countDocuments({ student_email: email }),
      Leave.find({ user_id: email }).lean(),
      AttendanceDispute.find({ student_email: email }).lean()
    ]);

    if (!user) return res.status(404).json({ detail: 'User not found' });

    await logSecurityEvent(email, req.userRole, 'PRIVACY_DATA_EXPORTED', {}, req);
    res.json({
      exported_at: new Date().toISOString(),
      notice: 'Biometric embeddings are excluded for security and privacy.',
      profile: user,
      biometric_metadata: bio || null,
      attendance_records_count: attendanceCount,
      leave_applications: leaves,
      attendance_disputes: disputes
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/privacy/delete-request ─────────────────────────────
router.post('/privacy/delete-request', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase().trim();
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : 'Student requested account/data deletion review';
    await User.updateOne(
      { email },
      {
        $set: {
          'privacy_preferences.deletion_requested_at': new Date(),
          'privacy_preferences.deletion_reason': reason
        }
      }
    );
    await logSecurityEvent(email, req.userRole, 'ACCOUNT_DELETION_REQUESTED', { reason }, req);
    res.json({
      success: true,
      message: 'Your data deletion request has been logged for institutional compliance review.'
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── GET /auth/session ────────────────────────────────────────────
router.get('/session', authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail }).lean();
    if (!user) return res.status(404).json({ valid: false, detail: 'User not found' });
    const resolved = await resolveUserWorkspaces(user);
    const activeWorkspace = !req.isPreWorkspace
      ? (resolved.workspaces.find((w) => w.id === req.userWorkspaceId) || resolved.workspaces[0] || null)
      : null;

    res.json({
      valid: true,
      workspace_pending: Boolean(req.isPreWorkspace),
      requires_workspace_selection: Boolean(req.isPreWorkspace && resolved.workspaces.length > 1),
      account_state: resolved.accountState,
      active_workspace: activeWorkspace ? sanitizeWorkspaceForClient(activeWorkspace) : null,
      workspaces: resolved.workspaces.map(sanitizeWorkspaceForClient),
      user: {
        id: user._id.toString(),
        email: user.email,
        role: req.isPreWorkspace ? null : (activeWorkspace?.role || req.userRole || user.role),
        full_name: user.full_name,
        college_id: req.isPreWorkspace ? null : (activeWorkspace?.institution?.id ?? req.userCollegeId ?? user.college_id ?? null),
        workspace_id: activeWorkspace?.id || null,
        email_verified: Boolean(user.email_verified),
        mfa_enabled: Boolean(user.mfa?.enabled),
        biometric_registered: Boolean(user.biometric_registered),
        setup_completed: Boolean(user.setup_completed)
      }
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/send-verification & /resend-verification ───────────
    router.post(['/send-verification', '/resend-verification'], limitOtpSend, validate(verificationSendSchema), verificationController.sendEmailVerification);

// ─── POST /auth/verify-email ──────────────────────────────────────
router.post('/verify-email', limitOtpVerify, validate(verificationVerifySchema), verificationController.createVerifyEmailHandler(logSecurityEvent));

// ─── GET /auth/students ───────────────────────────────────────────
router.get('/students', authenticate, requireRole(['teacher', 'hod', 'principal', 'management', 'admin', 'super_admin']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = buildTenantUserFilter(tenant, { role: 'student' });
    const students = await User.find(filter).lean();
    const result = students.map(s => ({
      email: s.email,
      full_name: s.full_name,
      student_id: s.student_id || '000',
      profilePhotoUrl: s.profilePhotoUrl || s.avatar_url || null,
      avatar_url: s.profilePhotoUrl || s.avatar_url || null
    }));
    res.json(result);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/upload-student-face ─────────────────────────────────
router.post('/upload-student-face', authenticate, requireRole(['teacher', 'hod', 'principal', 'admin', 'super_admin']), (req, res) => {
  datasetUpload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ detail: 'Invalid upload request.' });
    }
    if (!req.file) {
      return res.status(400).json({ detail: "No file uploaded" });
    }
    res.json({ message: `Successfully uploaded ${req.file.filename} for student.` });
  });
});

// Helper handler for profile photo uploads using Multer memoryStorage and Sharp optimization
const handleProfilePhotoUpload = async (req, res) => {
  const uploadMiddleware = memoryAvatarUpload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'photo', maxCount: 1 },
    { name: 'avatar', maxCount: 1 }
  ]);

  uploadMiddleware(req, res, async (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ success: false, detail: "File too large. Maximum size is 2MB." });
      }
      return res.status(400).json({ success: false, detail: 'Invalid upload request.' });
    }

    const file = (req.files && (req.files.file?.[0] || req.files.photo?.[0] || req.files.avatar?.[0])) || req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({ success: false, detail: "No image file uploaded." });
    }

    try {
      const buffer = file.buffer;
      // Validate magic bytes to verify true image format
      const isJpeg = buffer.length > 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;
      const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47;
      const isWebp = buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';

      if (!isJpeg && !isPng && !isWebp) {
        return res.status(400).json({ success: false, detail: "Invalid image content. File signature does not match JPEG, PNG, or WebP." });
      }

      // Generate UUID-based filename and safe destination path
      const fileUuid = crypto.randomUUID();
      const outputFilename = `avatar_${fileUuid}.webp`;
      const outputPath = path.join(avatarsDir, outputFilename);

      // Re-encode via Sharp: resize to 400x400 cover crop, strip EXIF metadata, convert to WebP
      await sharp(buffer)
        .resize(400, 400, {
          fit: 'cover',
          position: 'center'
        })
        .rotate() // auto-orient based on EXIF before stripping
        .withMetadata(false) // strip all EXIF metadata for privacy & security
        .webp({ quality: 85 })
        .toFile(outputPath);

      // Delete prior avatar file if it was a local file in avatarsDir
      const user = await User.findOne({ email: req.userEmail });
      if (user && (user.profilePhotoUrl || user.avatar_url)) {
        const oldUrl = user.profilePhotoUrl || user.avatar_url;
        const oldFilename = path.basename(oldUrl);
        if (oldFilename && oldFilename !== outputFilename) {
          const oldPath = path.join(avatarsDir, oldFilename);
          if (fs.existsSync(oldPath)) {
            try {
              fs.unlinkSync(oldPath);
            } catch (unlinkErr) {
              console.warn("Could not delete old avatar:", unlinkErr.message);
            }
          }
        }
      }

      const avatarUrl = `/static/avatars/${outputFilename}`;
      await User.updateOne(
        { email: req.userEmail },
        {
          $set: {
            avatar_url: avatarUrl,
            profilePhotoUrl: avatarUrl,
            profilePhotoPublicId: outputFilename
          }
        }
      );

      const updatedUser = await User.findOne({ email: req.userEmail }).lean();

      return res.json({
        success: true,
        message: "Profile photo updated successfully.",
        profilePhotoUrl: avatarUrl,
        avatar_url: avatarUrl,
        profilePhotoPublicId: outputFilename,
        user: {
          id: updatedUser._id.toString(),
          name: updatedUser.full_name,
          email: updatedUser.email,
          role: updatedUser.role,
          profilePhotoUrl: avatarUrl,
          avatar_url: avatarUrl
        }
      });
    } catch (processErr) {
      console.error("Avatar image processing error:", processErr);
      return res.status(500).json({ success: false, detail: "Failed to process and optimize image: " + processErr.message });
    }
  });
};

// ─── POST /auth/update-profile-photo & aliases ──────────────────────────
router.post('/update-profile-photo', authenticate, handleProfilePhotoUpload);
router.post('/upload-avatar', authenticate, handleProfilePhotoUpload);
router.patch('/users/me/profile-photo', authenticate, handleProfilePhotoUpload);
router.post('/users/me/profile-photo', authenticate, handleProfilePhotoUpload);

// ─── DELETE /api/users/me/profile-photo & DELETE /auth/delete-avatar ────────
const handleProfilePhotoDelete = async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail });
    if (user && (user.profilePhotoUrl || user.avatar_url)) {
      const oldUrl = user.profilePhotoUrl || user.avatar_url;
      const oldFilename = oldUrl.split('/').pop();
      if (oldFilename) {
        const oldPath = path.join(avatarsDir, oldFilename);
        if (fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch (e) {
            console.error("Failed to delete old avatar file:", e);
          }
        }
      }
    }

    await User.updateOne(
      { email: req.userEmail },
      {
        $unset: {
          avatar_url: 1,
          profilePhotoUrl: 1,
          profilePhotoPublicId: 1
        }
      }
    );

    const updatedUser = await User.findOne({ email: req.userEmail }).lean();

    res.json({
      success: true,
      message: "Profile photo deleted successfully.",
      profilePhotoUrl: null,
      avatar_url: null,
      user: {
        id: updatedUser._id.toString(),
        name: updatedUser.full_name,
        email: updatedUser.email,
        role: updatedUser.role,
        profilePhotoUrl: null,
        avatar_url: null
      }
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
};

router.delete('/users/me/profile-photo', authenticate, handleProfilePhotoDelete);
router.delete('/delete-avatar', authenticate, handleProfilePhotoDelete);

// ─── POST /auth/train-faces ───────────────────────────────────────
router.post('/train-faces', authenticate, requireRole(['teacher', 'hod', 'principal', 'admin', 'super_admin']), async (req, res) => {
  try {
    const pythonScript = path.join(__dirname, '../../../core/train_faces.py');
    const venvPython = path.join(__dirname, '../../../venv/Scripts/python.exe');
    const pythonExecutable = fs.existsSync(venvPython) ? venvPython : 'python';
    console.log(`Initiating background model training via: ${pythonExecutable} ${pythonScript}`);

    // Spawn background python training task
    const py = spawn(pythonExecutable, [pythonScript], {
      detached: true,
      stdio: 'ignore'
    });

    py.unref(); // Allow node to exit independently of this spawned process

    res.json({ message: "AI face recognition model training initiated in the background." });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/token/refresh ──────────────────────────────────────
router.post('/token/refresh', async (req, res) => {
  try {
    const browserClient = Boolean(req.headers.origin);
    const refresh_token = req.body?.refresh_token || (browserClient ? readRefreshCookie(req) : null);
    if (!refresh_token) {
      if (browserClient) clearRefreshCookie(res);
      return res.status(400).json({ detail: 'Refresh token is required' });
    }

    const result = await rotateRefreshToken(refresh_token, req, res, browserClient, logSecurityEvent);
    if (result.status !== 200) {
      return res.status(result.status).json({ detail: result.detail });
    }
    return res.json(result.payload);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── GET /auth/sessions/active & /auth/sessions ────────────────────
router.get(['/sessions/active', '/sessions'], authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const rawAuth = req.headers['authorization'] || '';
    const tokenPart = rawAuth.includes(' ') ? rawAuth.split(' ')[1] : rawAuth;
    const currentTokenHash = tokenPart ? crypto.createHash('sha256').update(tokenPart).digest('hex') : null;

    const sessions = await UserSession.find({ userId: req.userEmail }).sort({ lastActive: -1 }).lean();
    const result = sessions.map(s => ({
      id: s._id.toString(),
      device: s.device || 'Authorized Device',
      ip: s.ip || req.ip || '127.0.0.1',
      location: s.location || 'Current Network',
      workspace_id: s.workspace_id || null,
      active_role: s.active_role || null,
      college_id: s.college_id || null,
      auth_method: s.auth_method || 'password',
      last_active: s.lastActive || new Date(),
      is_current: currentTokenHash ? currentTokenHash === s.tokenHash : false
    }));

    res.json(result);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/sessions/logout-all & /auth/logout-all ─────────────
router.post(['/sessions/logout-all', '/logout-all'], authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const currentToken = req.headers['authorization'].split(' ')[1];
    const currentTokenHash = crypto.createHash('sha256').update(currentToken).digest('hex');

    // Delete all sessions for this user EXCEPT the current one
    const otherSessions = await UserSession.find({
      userId: req.userEmail,
      tokenHash: { $ne: currentTokenHash }
    }).select('tokenHash').lean();
    if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
    for (const s of otherSessions) {
      if (s.tokenHash) global._revokedTestTokens.add(s.tokenHash);
    }
    await UserSession.deleteMany({
      userId: req.userEmail,
      tokenHash: { $ne: currentTokenHash }
    });

    await logSecurityEvent(req.userEmail, req.userRole, 'LOGOUT_EVENT', { scope: 'all_other_devices' }, req);

    res.json({ message: "Successfully logged out of all other devices" });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── POST /auth/logout ─────────────────────────────────────────────
// Revoke the current session (server-side) for a clean, secure logout.
router.post('/logout', authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const currentToken = req.headers['authorization'].split(' ')[1];
    const currentTokenHash = crypto.createHash('sha256').update(currentToken).digest('hex');
    if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
    global._revokedTestTokens.add(currentTokenHash);
    await UserSession.deleteOne({ userId: req.userEmail, tokenHash: currentTokenHash });

    await logSecurityEvent(req.userEmail, req.userRole, 'LOGOUT_EVENT', { scope: 'current_device' }, req);
    clearRefreshCookie(res);

    res.json({ message: "Logged out successfully" });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── DELETE /auth/sessions/:id ─────────────────────────────────────
// Revoke a specific device session belonging to the authenticated user.
router.delete('/sessions/:id', authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const { id } = req.params;
    const sessionToDelete = await UserSession.findOne({ _id: id, userId: req.userEmail });
    if (!sessionToDelete) {
      return res.status(404).json({ detail: "Session not found" });
    }
    if (sessionToDelete.tokenHash) {
      if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
      global._revokedTestTokens.add(sessionToDelete.tokenHash);
    }
    await UserSession.deleteOne({ _id: id, userId: req.userEmail });

    await logSecurityEvent(req.userEmail, req.userRole, 'SESSION_REVOKED', { scope: `device_${id}` }, req);

    res.json({ message: "Session revoked successfully" });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── MFA (TOTP + Recovery Codes + Step-Up) ─────────────────────────
router.post('/mfa/setup', authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail });
    if (!user) return res.status(404).json({ detail: 'User not found' });
    if (user.mfa?.enabled) {
      return res.status(400).json({ detail: 'MFA is already enabled. Disable it first to reconfigure.' });
    }
    const secret = TotpService.generateTotpSecret();
    const encrypted = TotpService.encryptSecret(secret);
    await User.updateOne(
      { _id: user._id },
      { $set: { 'mfa.totp_secret_encrypted': encrypted, 'mfa.enabled': false } }
    );
    const otpauthUrl = TotpService.buildOtpAuthUri({ secret, email: user.email });
    res.json({ success: true, secret, otpauth_url: otpauthUrl });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/mfa/verify', authenticateAllowPreWorkspace, validate(mfaCodeSchema), async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail });
    if (!user || !user.mfa?.totp_secret_encrypted) {
      return res.status(400).json({ detail: 'MFA setup has not been initiated.' });
    }
    const secret = TotpService.decryptSecret(user.mfa.totp_secret_encrypted);
    if (!TotpService.verifyTotp(secret, req.body.code)) {
      return res.status(401).json({ detail: 'Invalid authenticator code.' });
    }
    const { plain, hashes } = TotpService.generateRecoveryCodes(8);
    const now = new Date();
    await User.updateOne(
      { _id: user._id },
      { $set: { 'mfa.enabled': true, 'mfa.recovery_code_hashes': hashes, 'mfa.enrolled_at': now } }
    );
    if (req.userSession?._id) {
      await UserSession.updateOne(
        { _id: req.userSession._id },
        { $set: { mfa_verified: true, mfa_verified_at: now, auth_assurance: 'mfa' } }
      ).catch(() => {});
    }
    await logSecurityEvent(req.userEmail, req.userRole || user.role, 'MFA_ENABLED', {}, req);
    res.json({ success: true, mfa_enabled: true, recovery_codes: plain });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/mfa/disable', authenticateAllowPreWorkspace, validate(mfaDisableSchema), async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail });
    if (!user || !user.mfa?.enabled) {
      return res.status(400).json({ detail: 'MFA is not currently enabled.' });
    }
    const { code } = req.body;
    let verified = false;
    if (code && user.mfa?.totp_secret_encrypted) {
      const secret = TotpService.decryptSecret(user.mfa.totp_secret_encrypted);
      verified = TotpService.verifyTotp(secret, code);
    }
    if (!verified) {
      return res.status(401).json({ detail: 'Valid authenticator code required to disable MFA.' });
    }
    await User.updateOne(
      { _id: user._id },
      { $set: { 'mfa.enabled': false, 'mfa.totp_secret_encrypted': null, 'mfa.recovery_code_hashes': [] } }
    );
    await UserSession.updateMany(
      { userId: req.userEmail },
      { $set: { mfa_verified: false, mfa_verified_at: null, auth_assurance: 'password' } }
    ).catch(() => {});
    await logSecurityEvent(req.userEmail, req.userRole || user.role, 'MFA_DISABLED', {}, req);
    res.json({ success: true, mfa_enabled: false, message: 'MFA disabled successfully.' });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/mfa/challenge', limitOtpVerify, async (req, res) => {
  try {
    const { mfa_token, code } = req.body || {};
    if (!mfa_token || !code) {
      return res.status(400).json({ detail: 'mfa_token and verification code are required.' });
    }
    const payload = AuthService.decodeToken(mfa_token);
    if (!payload || !payload.mfa_pending || !payload.sub) {
      return res.status(401).json({ detail: 'Invalid or expired MFA challenge token.' });
    }
    const user = await User.findOne({ email: payload.sub.toLowerCase() });
    if (!user || (user.account_status && user.account_status !== 'active') || !user.mfa?.enabled) {
      return res.status(401).json({ detail: 'MFA challenge failed.' });
    }

    const membership = await loginPolicy.validateInstitutionMembership(user);
    if (!membership.ok) {
      return res.status(membership.status).json({ detail: membership.detail, account_state: membership.accountState });
    }

    const isStepUp = payload.purpose === 'workspace_step_up' && payload.target_workspace_id;
    const ok = await verifyMfaFactor(user, code, { allowRecovery: !isStepUp });
    if (!ok) {
      await logSecurityEvent(user.email, user.role, 'MFA_CHALLENGE_FAILED', { purpose: payload.purpose || 'login' }, req);
      return res.status(401).json({ detail: 'Invalid verification or recovery code.' });
    }

    await logSecurityEvent(user.email, user.role, 'MFA_VERIFIED', { purpose: payload.purpose || 'login' }, req);

    if (isStepUp) {
      const currentSession = payload.session_id ? await UserSession.findById(payload.session_id) : null;
      if (!currentSession || currentSession.userId.toLowerCase() !== user.email.toLowerCase()) {
        return res.status(401).json({ detail: 'Original session is no longer active. Please sign in again.' });
      }
      currentSession.mfa_verified = true;
      currentSession.mfa_verified_at = new Date();
      const switched = await selectOrSwitchWorkspace({
        user: typeof user.toObject === 'function' ? user.toObject() : user,
        session: currentSession,
        targetWorkspaceId: payload.target_workspace_id,
        rememberWorkspace: payload.remember_workspace,
        mfaCode: code,
        req,
        res,
        mode: currentSession.workspace_pending ? 'select' : 'switch',
        sessionService,
        logSecurityEvent,
      });
      return res.status(switched.status).json(switched.body);
    }

    const completion = await authCompletionService.completeAuthenticatedSignIn({
      user: typeof user.toObject === 'function' ? user.toObject() : user,
      authMethod: payload.auth_method || 'mfa',
      rememberMe: Boolean(payload.remember_me),
      mfaVerified: true,
      requestedRole: payload.requested_role || null,
      requestedWorkspaceId: payload.requested_workspace_id || null,
      useLastWorkspace: Boolean(payload.use_last_workspace),
      message: 'MFA verified',
      req,
      res,
      logSecurityEvent,
    });
    return res.status(completion.status).json(completion.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/mfa/step-up', authenticateAllowPreWorkspace, limitOtpVerify, validate(mfaStepUpSchema), async (req, res) => {
  try {
    const { mfa_token, target_workspace_id, code, remember_workspace } = req.body;
    const user = await User.findOne({ email: req.userEmail });
    if (!user || !user.mfa?.enabled) {
      return res.status(400).json({ detail: 'MFA is not enabled on this account.' });
    }

    let targetId = target_workspace_id || null;
    let rememberPref = remember_workspace;
    if (mfa_token) {
      const payload = AuthService.decodeToken(mfa_token);
      if (
        !payload ||
        payload.purpose !== 'workspace_step_up' ||
        payload.sub?.toLowerCase() !== req.userEmail ||
        (payload.session_id && req.userSession?._id && payload.session_id !== req.userSession._id.toString())
      ) {
        return res.status(401).json({ detail: 'Invalid or expired step-up token.' });
      }
      if (target_workspace_id && payload.target_workspace_id && target_workspace_id !== payload.target_workspace_id) {
        return res.status(403).json({ detail: 'Step-up token does not match requested workspace.' });
      }
      targetId = payload.target_workspace_id;
      if (rememberPref === undefined) rememberPref = payload.remember_workspace;
    }

    if (!targetId) {
      const ok = await verifyMfaFactor(user, code, { allowRecovery: false });
      if (!ok) {
        await logSecurityEvent(req.userEmail, req.userRole || user.role, 'MFA_CHALLENGE_FAILED', { purpose: 'step_up' }, req);
        return res.status(401).json({ detail: 'Invalid authenticator code.' });
      }
      const now = new Date();
      if (req.userSession?._id) {
        await UserSession.updateOne(
          { _id: req.userSession._id },
          { $set: { mfa_verified: true, mfa_verified_at: now, auth_assurance: 'step_up_mfa' } }
        );
      }
      await logSecurityEvent(req.userEmail, req.userRole || user.role, 'MFA_STEP_UP_VERIFIED', { result: 'success' }, req);
      return res.json({ success: true, mfa_verified: true, message: 'Step-up verification complete.' });
    }

    const result = await selectOrSwitchWorkspace({
      user: typeof user.toObject === 'function' ? user.toObject() : user,
      session: req.userSession,
      targetWorkspaceId: targetId,
      rememberWorkspace: rememberPref,
      mfaCode: code,
      req,
      res,
      mode: req.isPreWorkspace ? 'select' : 'switch',
      sessionService,
      logSecurityEvent,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── Unified Workspaces Discovery, Selection & Switching ────────────
router.get('/workspaces', authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail }).select('-password -mfa.totp_secret_encrypted -mfa.recovery_code_hashes').lean();
    if (!user) return res.status(404).json({ detail: 'User not found.' });

    const resolved = await resolveUserWorkspaces(user);
    const sanitizedWorkspaces = resolved.workspaces.map(sanitizeWorkspaceForClient);
    const activeWorkspace = !req.isPreWorkspace
      ? (sanitizedWorkspaces.find((w) => w.id === req.userWorkspaceId) || sanitizedWorkspaces.find((w) => w.role === req.userRole && (!req.userCollegeId || w.institution?.id === req.userCollegeId)) || null)
      : null;

    res.json({
      success: true,
      user: {
        id: user._id.toString(),
        name: user.full_name,
        email: user.email,
        email_verified: Boolean(user.email_verified),
        mfa_enabled: Boolean(user.mfa?.enabled),
      },
      workspaces: sanitizedWorkspaces,
      ineligible_memberships: resolved.ineligibleMemberships,
      active_workspace: activeWorkspace,
      requires_workspace_selection: Boolean(req.isPreWorkspace && sanitizedWorkspaces.length > 1),
      requiresWorkspaceSelection: Boolean(req.isPreWorkspace && sanitizedWorkspaces.length > 1),
      workspace_pending: Boolean(req.isPreWorkspace),
      account_state: resolved.accountState,
      last_workspace_id: resolved.lastWorkspaceId,
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth:Workspaces');
  }
});

router.get('/workspace/current', authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail }).select('-password -mfa.totp_secret_encrypted -mfa.recovery_code_hashes').lean();
    if (!user) return res.status(404).json({ detail: 'User not found.' });

    const resolved = await resolveUserWorkspaces(user);
    const activeWorkspace = !req.isPreWorkspace
      ? (resolved.workspaces.find((w) => w.id === req.userWorkspaceId) || resolved.workspaces.find((w) => w.role === req.userRole && (!req.userCollegeId || w.institution?.id === req.userCollegeId)) || null)
      : null;

    res.json({
      success: true,
      workspace_pending: Boolean(req.isPreWorkspace || !activeWorkspace),
      account_state: resolved.accountState,
      workspace: activeWorkspace ? sanitizeWorkspaceForClient(activeWorkspace) : null,
      permissions: activeWorkspace ? activeWorkspace.permissions : [],
      auth_assurance: req.userSession?.auth_assurance || 'password',
      mfa_verified: Boolean(req.userSession?.mfa_verified),
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth:WorkspaceCurrent');
  }
});

router.post('/workspaces/select', authenticateAllowPreWorkspace, validate(workspaceSelectSchema), async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail }).lean();
    const result = await selectOrSwitchWorkspace({
      user,
      session: req.userSession,
      targetWorkspaceId: req.body.workspace_id,
      rememberWorkspace: req.body.remember_workspace,
      mfaCode: req.body.mfa_code || '',
      req,
      res,
      mode: 'select',
      sessionService,
      logSecurityEvent,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth:WorkspaceSelect');
  }
});

router.post('/workspaces/switch', authenticateAllowPreWorkspace, validate(workspaceSelectSchema), async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail }).lean();
    const result = await selectOrSwitchWorkspace({
      user,
      session: req.userSession,
      targetWorkspaceId: req.body.workspace_id,
      rememberWorkspace: req.body.remember_workspace,
      mfaCode: req.body.mfa_code || '',
      req,
      res,
      mode: 'switch',
      sessionService,
      logSecurityEvent,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth:WorkspaceSwitch');
  }
});

// ─── Account Linking & Providers ────────────────────────────────────
router.get('/providers', authenticateAllowPreWorkspace, async (req, res) => {
  try {
    const user = await User.findOne({ email: req.userEmail }, 'password oauth_providers mfa.enabled').lean();
    if (!user) return res.status(404).json({ detail: 'User not found' });
    res.json({
      success: true,
      has_password: Boolean(user.password),
      mfa_enabled: Boolean(user.mfa?.enabled),
      providers: (user.oauth_providers || []).map(p => ({
        provider: p.provider,
        email: p.email,
        linked_at: p.linked_at
      }))
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/providers/complete-link', limitLoginPassword, async (req, res) => {
  try {
    const { link_token, current_password, otp_code, mfa_code } = req.body || {};
    if (!link_token || typeof link_token !== 'string') {
      return res.status(400).json({ detail: 'link_token is required.' });
    }
    const result = await oauthLinkService.completeLinkAndSignIn({
      link_token: link_token.trim(),
      current_password: typeof current_password === 'string' ? current_password : '',
      otp_code: typeof otp_code === 'string' ? otp_code.trim() : '',
      mfa_code: typeof mfa_code === 'string' ? mfa_code.trim() : '',
      req,
      res,
      logSecurityEvent,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/providers/:provider/link/init', authenticate, limitOtpVerify, async (req, res) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!oauthLinkService.isSupportedProvider(provider)) {
      return res.status(400).json({ detail: 'Unsupported provider.' });
    }
    const configured =
      (provider === 'google' && googleProvider.isGoogleWebConfigured()) ||
      (provider === 'github' && githubProvider.isGithubWebConfigured()) ||
      (provider === 'linkedin' && linkedinProvider.isLinkedinWebConfigured());
    if (!configured) {
      return res.status(503).json({ detail: `${oauthLinkService.PROVIDER_LABELS[provider]} OAuth is not configured on the server.` });
    }

    const user = await User.findOne({ email: req.userEmail });
    if (!user) return res.status(404).json({ detail: 'User not found' });

    const { current_password, mfa_code, otp_code, return_to, redirect_origin } = req.body || {};
    const reauthenticated = await oauthLinkService.reauthenticateForLink(user, {
      current_password,
      mfa_code,
      otp_code,
    });
    if (!reauthenticated) {
      return res.status(401).json({ detail: 'Reauthentication required before linking an external provider.' });
    }

    const portalOrigin = resolveSafePortalRedirect(redirect_origin || req.headers.origin || req.headers.referer);
    const linkIntent = oauthLinkService.createLinkIntentToken({
      user,
      provider,
      returnTo: return_to,
      portalOrigin,
    });
    return res.json({ success: true, link_intent: linkIntent });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/providers/:provider/link', authenticate, async (req, res) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!['google', 'github', 'linkedin'].includes(provider)) {
      return res.status(400).json({ detail: 'Unsupported provider.' });
    }
    const user = await User.findOne({ email: req.userEmail });
    if (!user) return res.status(404).json({ detail: 'User not found' });

    // Require reauthentication (current password, active MFA code, or email OTP for passwordless accounts) before linking a new provider
    const { current_password, mfa_code, otp_code, idToken, code } = req.body || {};
    const reauthenticated = await oauthLinkService.reauthenticateForLink(user, {
      current_password,
      mfa_code,
      otp_code,
    });
    if (!reauthenticated) {
      return res.status(401).json({ detail: 'Reauthentication required before linking an external provider.' });
    }

    let providerId = null;
    let providerEmail = null;
    let providerAvatar = null;
    if (provider === 'google') {
      if (!idToken) return res.status(400).json({ detail: 'Google idToken is required.' });
      const verified = await verifyGoogleIdToken(idToken);
      if (verified.error) return res.status(verified.status).json({ detail: verified.detail });
      providerId = verified.providerId;
      providerEmail = verified.email;
      providerAvatar = verified.picture || null;
    } else if (provider === 'github') {
      if (!code) return res.status(400).json({ detail: 'GitHub authorization code is required.' });
      const client_id = process.env.GITHUB_CLIENT_ID;
      const client_secret = process.env.GITHUB_CLIENT_SECRET;
      if (!client_id || !client_secret) return res.status(503).json({ detail: 'GitHub Auth is not configured on the server.' });
      const gh = await exchangeGithubCodeForUser(code, client_id, client_secret);
      if (gh.error) return res.status(401).json({ detail: gh.error });
      providerId = gh.providerId;
      providerEmail = gh.email;
      providerAvatar = gh.avatarUrl || null;
    } else {
      if (!code) return res.status(400).json({ detail: 'LinkedIn authorization code is required.' });
      if (!linkedinProvider.isLinkedinWebConfigured()) {
        return res.status(503).json({ detail: 'LinkedIn Auth is not configured on the server.' });
      }
      const li = await exchangeLinkedinCodeForUser(
        code,
        process.env.LINKEDIN_CLIENT_ID,
        process.env.LINKEDIN_CLIENT_SECRET,
        { redirectUri: req.body?.redirect_uri || resolveLinkedinRedirectUri(req) }
      );
      if (li.error) return res.status(401).json({ detail: li.error });
      providerId = li.providerId;
      providerEmail = li.email;
      providerAvatar = li.avatarUrl || null;
    }

    if (!providerId) return res.status(400).json({ detail: 'Provider identity could not be verified.' });
    const existingOwner = await User.findOne({
      'oauth_providers.provider': provider,
      'oauth_providers.provider_user_id': providerId,
      _id: { $ne: user._id }
    });
    if (existingOwner) {
      return res.status(409).json({ detail: 'This external account is already linked to another user.' });
    }

    const alreadyLinked = (user.oauth_providers || []).some(p => p.provider === provider && p.provider_user_id === providerId);
    const linkUpdate = {};
    if (!alreadyLinked) {
      linkUpdate.$push = { oauth_providers: { provider, provider_user_id: providerId, email: providerEmail, linked_at: new Date() } };
    }
    if (providerAvatar && !user.profilePhotoUrl && !user.avatar_url) {
      linkUpdate.$set = { avatar_url: providerAvatar, profilePhotoUrl: providerAvatar };
    }
    if (Object.keys(linkUpdate).length > 0) {
      await User.updateOne({ _id: user._id }, linkUpdate);
    }
    await logSecurityEvent(req.userEmail, user.role, 'PROVIDER_LINKED', { provider }, req);
    res.json({ success: true, message: `${provider} linked successfully.` });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.delete('/providers/:provider', authenticate, async (req, res) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!['google', 'github', 'linkedin'].includes(provider)) {
      return res.status(400).json({ detail: 'Unsupported provider.' });
    }
    const user = await User.findOne({ email: req.userEmail });
    if (!user) return res.status(404).json({ detail: 'User not found' });

    const remaining = (user.oauth_providers || []).filter(p => p.provider !== provider);
    if (!user.password && remaining.length === 0) {
      return res.status(400).json({ detail: 'Cannot unlink your final sign-in method. Set a password first.' });
    }
    await User.updateOne({ _id: user._id }, { $set: { oauth_providers: remaining } });
    await logSecurityEvent(req.userEmail, user.role, 'PROVIDER_UNLINKED', { provider }, req);
    res.json({ success: true, message: `${provider} unlinked successfully.` });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── Institutional Invitations ──────────────────────────────────────
router.post('/invitations', authenticate, requireRole(['admin', 'super_admin', 'principal']), validate(invitationCreateSchema), async (req, res) => {
  try {
    const { email, role, department, expires_hours } = req.body;
    if (role === 'admin' && req.userRole !== 'super_admin') {
      return res.status(403).json({ detail: 'Only super_admin can invite admin accounts.' });
    }
    const tenant = await resolveAdminTenant(req);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + expires_hours * 60 * 60 * 1000);

    await Invitation.create({
      token_hash: tokenHash,
      email,
      role,
      college_id: tenant.collegeId || null,
      college_name: tenant.collegeName || null,
      department: department || null,
      invited_by: req.userEmail,
      status: 'pending',
      expires_at: expiresAt
    });

    await logSecurityEvent(req.userEmail, req.userRole, 'INVITATION_CREATED', { invited_email: email, role }, req);
    res.status(201).json({
      success: true,
      invitation_token: rawToken,
      expires_at: expiresAt
    });
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

router.post('/invitations/accept', limitRegister, validate(invitationAcceptSchema), async (req, res) => {
  try {
    const { token, full_name, password } = req.body;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const now = new Date();
    const invite = await Invitation.findOneAndUpdate(
      { token_hash: tokenHash, status: 'pending', expires_at: { $gt: now } },
      { $set: { status: 'accepted', accepted_at: now } },
      { new: true }
    );
    if (!invite) {
      return res.status(400).json({ detail: 'Invalid, expired, or already used invitation token.' });
    }

    const pwError = validatePasswordPolicy(password, invite.email);
    if (pwError) {
      await Invitation.updateOne({ _id: invite._id }, { $set: { status: 'pending', accepted_at: null } });
      return res.status(400).json({ detail: pwError });
    }

    const hashedPassword = await AuthService.hashPassword(password);
    let user = await User.findOne({ email: invite.email });
    if (user && ['suspended', 'archived'].includes(user.account_status)) {
      await Invitation.updateOne({ _id: invite._id }, { $set: { status: 'pending', accepted_at: null } });
      return res.status(403).json({ detail: 'This account is suspended or archived and cannot accept invitations.' });
    }
    try {
      if (!user) {
        user = await User.create({
          email: invite.email,
          full_name,
          role: invite.role,
          password: hashedPassword,
          email_verified: true,
          account_status: 'active',
          college_id: invite.college_id,
          college: invite.college_name,
          department: invite.department,
          institutions: invite.college_id ? [{
            college_id: invite.college_id,
            college_name: invite.college_name,
            role: invite.role,
            roles: [invite.role],
            department: invite.department,
            status: 'active'
          }] : []
        });
      } else {
        const existingInsts = Array.isArray(user.institutions) ? [...user.institutions] : [];
        const targetCid = invite.college_id || user.college_id || null;
        if (targetCid) {
          const idx = existingInsts.findIndex((i) => String(i.college_id) === String(targetCid));
          if (idx >= 0) {
            const cur = existingInsts[idx];
            const roleSet = new Set([
              ...(cur.role ? [String(cur.role).toLowerCase()] : []),
              ...(Array.isArray(cur.roles) ? cur.roles.map((r) => String(r).toLowerCase()) : []),
              String(invite.role).toLowerCase(),
            ]);
            cur.roles = Array.from(roleSet);
            cur.role = cur.role || invite.role;
            cur.status = 'active';
            if (invite.department && !cur.department) cur.department = invite.department;
            cur.updated_at = now;
          } else {
            existingInsts.push({
              college_id: targetCid,
              college_name: invite.college_name || user.college || null,
              role: invite.role,
              roles: [invite.role],
              department: invite.department || undefined,
              status: 'active',
              joined_at: now,
            });
          }
        }
        await User.updateOne(
          { _id: user._id },
          {
            $set: {
              full_name: user.full_name || full_name,
              password: user.password || hashedPassword,
              email_verified: true,
              account_status: 'active',
              role_provisioned: true,
              ...(targetCid ? { institutions: existingInsts } : {}),
              ...(!user.college_id && targetCid ? { college_id: targetCid, college: invite.college_name || user.college } : {}),
            }
          }
        );
        user = await User.findById(user._id);
      }
    } catch (persistErr) {
      await Invitation.updateOne({ _id: invite._id }, { $set: { status: 'pending', accepted_at: null } }).catch(() => { });
      throw persistErr;
    }

    const userObj = typeof user.toObject === 'function' ? user.toObject() : user;
    await logSecurityEvent(userObj.email, invite.role, 'INVITATION_ACCEPTED', { college_id: invite.college_id, role: invite.role }, req);

    const resolvedAfter = await resolveUserWorkspaces(userObj);
    const invitedWorkspace = resolvedAfter.workspaces.find(
      (w) => w.role === String(invite.role).toLowerCase() && (!invite.college_id || w.institution?.id === String(invite.college_id))
    );
    const completion = await authCompletionService.completeAuthenticatedSignIn({
      user: userObj,
      authMethod: 'invitation',
      rememberMe: false,
      mfaVerified: false,
      requestedWorkspaceId: invitedWorkspace?.id || null,
      message: 'Invitation accepted successfully',
      req,
      res,
      logSecurityEvent,
    });
    return res.status(completion.status).json(completion.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

// ─── Multi-Institution Switch (Session-Scoped) ──────────────────────
router.post('/switch-institution', authenticateAllowPreWorkspace, validate(switchInstitutionSchema), async (req, res) => {
  try {
    const targetCollegeId = req.body.college_id;
    const user = await User.findOne({ email: req.userEmail }).lean();
    if (!user) return res.status(404).json({ detail: 'User not found' });

    const resolved = await resolveUserWorkspaces(user);
    const requestedRole = req.body.role ? String(req.body.role).trim().toLowerCase() : null;
    const matchingWorkspaces = resolved.workspaces.filter((w) => w.institution?.id === targetCollegeId);

    const targetWorkspace = requestedRole
      ? matchingWorkspaces.find((w) => w.role === requestedRole)
      : (matchingWorkspaces.find((w) => w.role === req.userRole) || matchingWorkspaces[0]);

    if (!targetWorkspace) {
      if (req.userRole === 'super_admin') {
        const targetCollege = await College.findById(targetCollegeId).lean().catch(() => null);
        if (!targetCollege || targetCollege.is_active === false || targetCollege.status === 'suspended') {
          return res.status(404).json({ detail: 'Target institution not found or inactive.' });
        }
        if (user.mfa?.enabled && (!req.userSession?.mfa_verified || !req.userSession?.mfa_verified_at || (Date.now() - new Date(req.userSession.mfa_verified_at).getTime()) > 30 * 60 * 1000)) {
          const stepUpOk = req.body.mfa_code ? await verifyMfaFactor(user, req.body.mfa_code, { allowRecovery: false }) : false;
          if (!stepUpOk) {
            return res.status(403).json({ detail: 'Step-up verification required before switching institution.', code: 'MFA_STEP_UP_REQUIRED', step_up_required: true });
          }
        }
        const accessToken = AuthService.createAccessToken({
          sub: user.email,
          role: 'super_admin',
          college_id: targetCollegeId,
          workspace_id: `${targetCollegeId}::super_admin`,
          mfa_verified: Boolean(req.userSession?.mfa_verified || req.body.mfa_code),
        });
        let refreshToken;
        if (req.userSession?._id) {
          const nextHash = crypto.createHash('sha256').update(accessToken).digest('hex');
          const nextRef = crypto.randomBytes(32).toString('hex');
          const nextRefHash = crypto.createHash('sha256').update(nextRef).digest('hex');
          if (process.env.NODE_ENV === 'test' && req.userSession.tokenHash) {
            if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
            global._revokedTestTokens.add(req.userSession.tokenHash);
          }
          await UserSession.updateOne(
            { _id: req.userSession._id },
            { $set: { tokenHash: nextHash, refreshTokenHash: nextRefHash, college_id: targetCollegeId, workspace_id: `${targetCollegeId}::super_admin`, active_role: 'super_admin', lastActive: new Date() } }
          );
          refreshToken = nextRef;
        } else {
          refreshToken = await registerSession(
            user.email,
            accessToken,
            req,
            Boolean(req.userSession?.remember_me),
            'institution_switch',
            targetCollegeId,
            { workspaceId: `${targetCollegeId}::super_admin`, activeRole: 'super_admin', mfaVerified: Boolean(req.userSession?.mfa_verified) }
          );
        }
        await logSecurityEvent(user.email, 'super_admin', 'INSTITUTION_SWITCHED', { college_id: targetCollegeId }, req);
        return res.json(formatAuthResponse({ ...user, college_id: targetCollegeId }, accessToken, refreshToken, 'Institution switched', req, res));
      }
      return res.status(403).json({ detail: 'Forbidden: No active membership in target institution.' });
    }

    const result = await selectOrSwitchWorkspace({
      user,
      session: req.userSession,
      targetWorkspaceId: targetWorkspace.id,
      rememberWorkspace: req.body.remember_workspace,
      mfaCode: req.body.mfa_code || '',
      req,
      res,
      mode: 'switch',
      sessionService,
      logSecurityEvent,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    reportInternalError(res, error, 'Auth');
  }
});

module.exports = router;
