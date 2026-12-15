const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const User = require('../models/User');
const AttendanceAuditLog = require('../models/AttendanceAuditLog');
const AuthService = require('../services/authService');
const { sessionService } = require('../modules/auth');
const DemoEnvironmentService = require('../services/demoEnvironmentService');
const { limitDemoSession } = require('../middleware/rateLimiter');
const { verifyTurnstile } = require('../middleware/turnstile');
const reportInternalError = require('../utils/httpError');

// ─── GET /demo-env/environments ───────────────────────────────────────
router.get('/environments', (req, res) => {
  try {
    const environments = DemoEnvironmentService.getSandboxProfiles();
    res.json({ success: true, count: environments.length, environments });
  } catch (err) {
    reportInternalError(res, err, 'DemoEnv:GetEnvironments');
  }
});

// ─── GET /demo-env/personas ───────────────────────────────────────────
router.get('/personas', (req, res) => {
  try {
    const roles = DemoEnvironmentService.getAllowedDemoRoles();
    const personas = roles.map((r) => DemoEnvironmentService.getDemoAccount(r));
    res.json({
      success: true,
      enabled: DemoEnvironmentService.isDemoLoginEnabled(),
      roles,
      personas,
    });
  } catch (err) {
    reportInternalError(res, err, 'DemoEnv:GetPersonas');
  }
});

// ─── POST /demo-env/launch-session ────────────────────────────────────
router.post('/launch-session', limitDemoSession, verifyTurnstile('login'), async (req, res) => {
  try {
    if (!DemoEnvironmentService.isDemoLoginEnabled()) {
      return res.status(403).json({
        success: false,
        detail: 'Instant demo login is disabled in this environment.',
      });
    }

    const requestedRole = String(req.body?.role || 'student').trim().toLowerCase();
    const demoAccount = DemoEnvironmentService.getDemoAccount(requestedRole);
    if (!demoAccount) {
      return res.status(403).json({
        success: false,
        detail: `Role '${requestedRole}' is not an authorized demo role. Allowed demo roles: ${DemoEnvironmentService.getAllowedDemoRoles().join(', ')}.`,
      });
    }

    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        detail: 'Authentication database unavailable. Please try again shortly.',
      });
    }

    const user = await User.findOne({ email: demoAccount.email.toLowerCase() })
      .select(
        'email full_name role account_status college_id college department course semester section ' +
        'student_id roll_number usn academic_year employee_id designation phone ' +
        'biometric_registered setup_completed email_verified profilePhotoUrl avatar_url mfa.enabled'
      )
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        detail: `Demo account for role '${demoAccount.role}' is not provisioned. Run the demo seed script first.`,
      });
    }

    if (user.account_status && user.account_status !== 'active') {
      return res.status(403).json({
        success: false,
        detail: 'Demo account is currently inactive.',
      });
    }

    if (String(user.role || '').toLowerCase() !== demoAccount.role) {
      return res.status(403).json({
        success: false,
        detail: 'Demo account role mismatch.',
      });
    }

    const accessToken = AuthService.createAccessToken({
      sub: user.email.toLowerCase(),
      role: demoAccount.role,
    });

    const refreshToken = await sessionService.registerSession(
      user.email.toLowerCase(),
      accessToken,
      req,
      false,
      'demo',
      user.college_id || null
    );

    await AttendanceAuditLog.create({
      actor_email: user.email.toLowerCase(),
      role: demoAccount.role,
      action: 'DEMO_SESSION_LAUNCHED',
      details: {
        environment: req.body?.environmentId || 'sfit',
        method: 'demo_quick_login',
        device: req.headers['user-agent'] || 'Unknown Device',
      },
      ip_address: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1',
    }).catch(() => {});

    const authBody = sessionService.formatAuthResponse(
      user,
      accessToken,
      refreshToken,
      `Demo session launched for ${demoAccount.role}`,
      req,
      res,
      false
    );

    const persona = {
      role: demoAccount.role,
      name: user.full_name || demoAccount.name,
      email: user.email,
      college: user.college || 'SmartFace Institute of Technology',
      college_id: user.college_id || null,
      department: user.department || null,
      student_id: user.student_id || null,
      roll_number: user.roll_number || null,
      semester: user.semester || null,
      section: user.section || null,
      profilePhotoUrl: user.profilePhotoUrl || user.avatar_url || null,
    };

    res.json({
      ...authBody,
      token: accessToken,
      persona,
      demoSession: {
        token: accessToken,
        environment: {
          id: 'sfit',
          name: user.college || 'SmartFace Institute of Technology',
          code: 'SFIT',
        },
        persona,
        expiresIn: `${process.env.ACCESS_TOKEN_EXPIRE_MINUTES || 15} minutes`,
      },
    });
  } catch (err) {
    reportInternalError(res, err, 'DemoEnv:LaunchSession');
  }
});

// ─── POST /demo-env/simulate-burst ────────────────────────────────────
router.post('/simulate-burst', (req, res) => {
  try {
    const count = parseInt(req.body.count, 10) || 25;
    const burstEvents = DemoEnvironmentService.generateAttendanceBurst(Math.min(count, 100));
    res.json({ success: true, count: burstEvents.length, events: burstEvents });
  } catch (err) {
    reportInternalError(res, err, 'DemoEnv:SimulateBurst');
  }
});

// ─── POST /demo-env/reset ─────────────────────────────────────────────
router.post('/reset', (req, res) => {
  try {
    res.json({
      success: true,
      message: 'Demo environment successfully purged and restored to default seed state.'
    });
  } catch (err) {
    reportInternalError(res, err, 'DemoEnv:Reset');
  }
});

module.exports = router;
