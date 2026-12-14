const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { trackJob } = require('../utils/jobTracker');

// Models
const Session = require('../models/Session');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const Leave = require('../models/Leave');
const AttendanceAnalytics = require('../models/AttendanceAnalytics');
const DepartmentAnalytics = require('../models/DepartmentAnalytics');
const AttendanceDispute = require('../models/AttendanceDispute');
const AttendanceAuditLog = require('../models/AttendanceAuditLog');
const { verifyAttendanceQrToken, isSessionAcceptingQr } = require('../utils/attendanceQr');
const {
  normalizeManualStatus,
  resolveCanonicalCollegeId,
  resolveTeacherContext,
  getAuthorisedStudentsForTeacher,
  isStudentInSessionRoster,
  getEffectiveSessionStatus,
} = require('../services/teacherService');
const { evaluateAttendanceEligibility } = require('../modules/enrolment/enrolment.eligibility');
const cache = require('../utils/cache');
const reportInternalError = require('../utils/httpError');
const { resolveAdminTenant, buildTenantUserFilter, isSameTenant } = require('../utils/tenantScope');

// Services
const notificationService = require('../services/notificationService');
const faceAiService = require('../services/faceAiService');
const {
  getStudentAttendanceSummary,
  getStudentAttendanceHistory,
  getInstitutionPolicy,
  toDateKey,
} = require('../services/studentAttendanceService');
const { tallyRecords, simulateScenario } = require('../services/attendanceCalculator');

function isMethodAllowed(session, method) {
  const raw = session?.verification_methods;
  if (!Array.isArray(raw) || raw.length === 0) return true;
  const normalized = raw.map((m) => String(m || '').trim().toLowerCase()).filter(Boolean);
  if (normalized.length === 0) return true;
  if (method === 'kiosk') {
    return normalized.includes('kiosk') || normalized.includes('face');
  }
  return normalized.includes(method);
}

function resolveCheckInStatus(session, timestamp = new Date()) {
  const thresholdMins = Number(session?.late_threshold_minutes);
  if (!Number.isFinite(thresholdMins) || thresholdMins <= 0 || !session?.start_time) {
    return 'Present';
  }
  const startMs = new Date(session.start_time).getTime();
  if (!Number.isFinite(startMs)) return 'Present';
  return (timestamp.getTime() - startMs) > thresholdMins * 60000 ? 'Late' : 'Present';
}

function buildAcceptingSessionCondition(session, { requireQrToken = false } = {}) {
  const now = new Date();
  const expectedEpoch = Number(session.qr_epoch || 1);
  const andClauses = [
    { $or: [{ status: { $in: ['active', 'resumed'] } }, { status: { $exists: false } }, { status: null }] },
    { $or: [{ expires_at: { $gt: now } }, { expires_at: null }, { expires_at: { $exists: false } }] },
  ];
  if (requireQrToken) {
    andClauses.push({
      $or: [
        { qr_epoch: expectedEpoch },
        ...(expectedEpoch === 1 ? [{ qr_epoch: { $exists: false } }, { qr_epoch: null }] : []),
      ],
    });
  }
  return {
    _id: session._id,
    is_active: true,
    ...(requireQrToken ? { qr_code: session.qr_code } : {}),
    $and: andClauses,
  };
}

async function commitAtomicCheckIn({ session, newRecord, requireQrToken = false, suppliedQrToken = null }) {
  const condition = buildAcceptingSessionCondition(session, { requireQrToken });
  const resolveRejection = (latest) => {
    if (requireQrToken && latest && isSessionAcceptingQr(latest, Date.now())) {
      return { status: 400, detail: 'Invalid QR code.' };
    }
    return {
      status: 409,
      detail: `Session is currently ${getEffectiveSessionStatus(latest)} and not accepting check-ins.`,
    };
  };

  let admissionRejection = null;
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const lockedSession = await Session.findOneAndUpdate(
        condition,
        { $inc: { 'telemetry.pending_verifications': 0 } },
        { session: dbSession, new: true }
      ).lean();
      if (!lockedSession || !isSessionAcceptingQr(lockedSession, Date.now()) || (requireQrToken && !verifyAttendanceQrToken(lockedSession, suppliedQrToken))) {
        const latest = await Session.findById(session._id).session(dbSession).lean();
        admissionRejection = resolveRejection(latest);
        return;
      }
      await newRecord.save({ session: dbSession });
    });
  } catch (txErr) {
    if (txErr && (txErr.code === 20 || /Transaction numbers are only allowed/i.test(txErr.message))) {
      const currentSession = await Session.findOne(condition).lean();
      if (!currentSession || !isSessionAcceptingQr(currentSession, Date.now()) || (requireQrToken && !verifyAttendanceQrToken(currentSession, suppliedQrToken))) {
        const latest = await Session.findById(session._id).lean();
        admissionRejection = resolveRejection(latest);
      } else {
        await newRecord.save();
        const postSession = await Session.findOne(condition).lean();
        if (!postSession || !isSessionAcceptingQr(postSession, Date.now())) {
          await Attendance.deleteOne({ _id: newRecord._id }).catch(() => { });
          const latest = await Session.findById(session._id).lean();
          admissionRejection = resolveRejection(latest);
        }
      }
    } else {
      throw txErr;
    }
  } finally {
    await dbSession.endSession();
  }
  return admissionRejection;
}
const {
  attendanceSubmissionsTotal,
  faceRecognitionDuration,
  aiInferenceDuration
} = require('../monitoring/metrics');
const crypto = require('crypto');

const multer = require('multer');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

const { authenticate, requireRole } = require('../middleware/auth');
const SHEET_URL = process.env.GSHEETS_URL || "";

// Security Audit Logging Helper
const auditLog = async (email, role, action, details, req) => {
  try {
    const ip = req ? (req.headers['x-forwarded-for'] || req.socket?.remoteAddress) : '127.0.0.1';
    await AttendanceAuditLog.create({
      actor_email: email || 'system@smartface.ai',
      college_id: details?.college_id || req?.userCollegeId || undefined,
      role: role || 'system',
      action,
      details,
      ip_address: ip
    });
  } catch (err) {
    console.error("Audit logging failed:", err);
  }
};

function csvCell(val) {
  let s = (val === null || val === undefined) ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return '"' + s.replace(/"/g, '""') + '"';
}

const canReadStudentAttendance = async (req, email) => {
  const role = (req.userRole || '').toLowerCase();
  const target = (email || '').toLowerCase();
  if (role === 'student') return req.userEmail?.toLowerCase() === target;
  if (role === 'super_admin') return true;
  if (!['admin', 'teacher', 'hod', 'principal', 'management'].includes(role)) return false;
  const [tenant, targetUser] = await Promise.all([
    resolveAdminTenant(req),
    User.findOne({ email: target }, 'college_id college').lean(),
  ]);
  if (!targetUser) return true; // let caller return 404 for unknown student
  return isSameTenant(tenant, targetUser);
};

// Heuristics Helper: Calculate Student Attendance Health Score from real DB data
const calculateHealthScore = async (email) => {
  try {
    const summary = await getStudentAttendanceSummary(email);
    if (!summary) {
      return { score: 100, standing: 'No Records', lates: 0, consecutiveAbsences: 0, percentage: 0 };
    }

    if (mongoose.connection.readyState === 1) {
      await AttendanceAnalytics.findOneAndUpdate(
        { student_email: email.toLowerCase() },
        {
          student_email: email.toLowerCase(),
          health_score: summary.health_score,
          standing: summary.standing,
          consecutive_absences: summary.risk?.consecutiveAbsences || 0,
          late_arrivals_count: summary.total_late || 0,
          last_calculated: new Date()
        },
        { upsert: true }
      ).catch(() => { });
    }

    return {
      score: summary.health_score,
      standing: summary.standing,
      lates: summary.total_late || 0,
      consecutiveAbsences: summary.risk?.consecutiveAbsences || 0,
      percentage: summary.overall_attendance ?? 0,
    };
  } catch (err) {
    console.error("Health score computation error:", err);
    return { score: 0, standing: 'Unavailable', lates: 0, consecutiveAbsences: 0, percentage: 0 };
  }
};

// ─── POST /attendance/mark ────────────────────────────────────────
router.post('/mark', authenticate, async (req, res) => {
  try {
    const { student_email: requestedStudentEmail, session_id, qr_code, latitude, longitude } = req.body;
    const role = (req.userRole || '').toLowerCase();
    const student_email = role === 'student' ? req.userEmail.toLowerCase() : requestedStudentEmail?.trim().toLowerCase();

    if (!['student', 'admin', 'super_admin', 'teacher'].includes(role)) {
      return res.status(403).json({ detail: 'Only students and staff can mark attendance.' });
    }
    if (!student_email) {
      return res.status(400).json({ detail: 'A valid student account is required.' });
    }
    if (typeof session_id !== 'string' || !mongoose.Types.ObjectId.isValid(session_id) || typeof qr_code !== 'string' || !qr_code) {
      return res.status(400).json({ detail: 'Session and QR code are required.' });
    }

    const session = await Session.findOne({ _id: session_id, is_active: true });
    if (!session) {
      return res.status(400).json({ detail: "Invalid or expired session" });
    }
    if (!isSessionAcceptingQr(session)) {
      return res.status(409).json({ detail: `Session is currently ${getEffectiveSessionStatus(session)} and not accepting QR check-ins.` });
    }

    if (!verifyAttendanceQrToken(session, qr_code)) {
      await Session.updateOne({ _id: session._id }, { $inc: { 'telemetry.failed_verifications': 1 } }).catch(() => { });
      return res.status(400).json({ detail: 'Invalid QR code.' });
    }
    const studentUser = await User.findOne({ email: student_email, role: 'student' }, 'email full_name student_id roll_number usn college_id college semester section account_status').lean();
    if (!studentUser) {
      return res.status(404).json({ detail: 'Student not found.' });
    }
    if (session.college_id && studentUser.college_id && session.college_id !== studentUser.college_id) {
      return res.status(403).json({ detail: 'Cross-institution attendance registration is not permitted.' });
    }
    const eligCheck = await evaluateAttendanceEligibility({ studentUser, session });
    if (!eligCheck.allowed) {
      return res.status(eligCheck.status || 403).json({ detail: eligCheck.detail });
    }
    if (role === 'teacher' && session.teacher_id.toLowerCase() !== req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'You can only mark attendance for your own session.' });
    }

    // Classroom Geofence verification
    if (session.latitude != null && session.longitude != null) {
      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        return res.status(403).json({ detail: 'Classroom geofence validation required. Please enable location permissions.' });
      }
      const R = 6371e3; // Earth radius in metres
      const phi1 = (session.latitude * Math.PI) / 180;
      const phi2 = (latitude * Math.PI) / 180;
      const deltaPhi = ((latitude - session.latitude) * Math.PI) / 180;
      const deltaLambda = ((longitude - session.longitude) * Math.PI) / 180;

      const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
        Math.cos(phi1) * Math.cos(phi2) *
        Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      const distance = R * c;

      const maxRadius = session.radius_meters || 150;
      if (distance > maxRadius) {
        return res.status(403).json({
          detail: `Geofence validation failed. You are ${Math.round(distance)}m away from the classroom (max: ${maxRadius}m).`
        });
      }
    }

    const timestamp = new Date();
    const receiptId = `SF-QR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const newRecord = new Attendance({
      student_email,
      session_id,
      college_id: session.college_id || studentUser.college_id || undefined,
      subject: session.subject,
      semester: studentUser.semester || undefined,
      receipt_id: receiptId,
      timestamp,
      status: "Present",
      verified_by: "qr"
    });

    const expectedEpoch = Number(session.qr_epoch || 1);
    const sessionAdmissionCondition = {
      _id: session._id,
      is_active: true,
      qr_code: session.qr_code,
      $and: [
        { $or: [{ qr_epoch: expectedEpoch }, ...(expectedEpoch === 1 ? [{ qr_epoch: { $exists: false } }, { qr_epoch: null }] : [])] },
        { $or: [{ status: { $in: ['active', 'resumed'] } }, { status: { $exists: false } }, { status: null }] },
      ],
    };

    const resolveRejection = (latest) => {
      if (latest && isSessionAcceptingQr(latest, Date.now())) {
        return { status: 400, detail: 'Invalid QR code.' };
      }
      return {
        status: 409,
        detail: `Session is currently ${getEffectiveSessionStatus(latest)} and not accepting QR check-ins.`,
      };
    };

    let admissionRejection = null;
    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const lockedSession = await Session.findOneAndUpdate(
          sessionAdmissionCondition,
          { $inc: { 'telemetry.pending_verifications': 0 } },
          { session: dbSession, new: true }
        ).lean();
        if (!lockedSession || !verifyAttendanceQrToken(lockedSession, qr_code)) {
          const latest = await Session.findById(session._id).session(dbSession).lean();
          admissionRejection = resolveRejection(latest);
          return;
        }
        await newRecord.save({ session: dbSession });
      });
    } catch (txErr) {
      if (txErr && (txErr.code === 20 || /Transaction numbers are only allowed/i.test(txErr.message))) {
        const currentSession = await Session.findOne(sessionAdmissionCondition).lean();
        if (!currentSession || !verifyAttendanceQrToken(currentSession, qr_code)) {
          const latest = await Session.findById(session._id).lean();
          admissionRejection = resolveRejection(latest);
        } else {
          await newRecord.save();
          const postSession = await Session.findOne(sessionAdmissionCondition).lean();
          if (!postSession || !isSessionAcceptingQr(postSession, Date.now())) {
            await Attendance.deleteOne({ _id: newRecord._id }).catch(() => { });
            const latest = await Session.findById(session._id).lean();
            admissionRejection = resolveRejection(latest);
          }
        }
      } else {
        throw txErr;
      }
    } finally {
      await dbSession.endSession();
    }

    if (admissionRejection) {
      return res.status(admissionRejection.status).json({ detail: admissionRejection.detail });
    }

    // Instrument successful QR attendance submission
    try {
      attendanceSubmissionsTotal.inc({
        status: 'success',
        method: 'qr',
        college_id: (session && (session.college_id || session.institution_id)) || req.userCollege || 'default'
      });
    } catch (_) { }

    // Audit Log
    await auditLog(student_email, 'student', 'ATTENDANCE_MARKED', { method: 'qr', session_id, subject: session.subject, receipt_id: receiptId }, req);

    // Notify student of successful check-in
    trackJob(notificationService.createNotification(
      student_email,
      'Attendance Registered',
      `Marked Present for ${session.subject} via Dynamic QR (${receiptId}).`,
      'attendance',
      'Info',
      { session_id, subject: session.subject, receipt_id: receiptId }
    ).catch(console.error));

    // Notify active authorized guardians (classroom attendance only)
    const { notifyAuthorizedGuardians } = require('../services/guardianService');
    trackJob(notifyAuthorizedGuardians(student_email, {
      title: 'Ward Classroom Attendance Recorded',
      message: `${studentUser.full_name || 'Your ward'} was marked Present for ${session.subject} (classroom session).`,
      type: 'attendance',
      priority: 'Info',
      extraData: { session_id, subject: session.subject, status: 'Present', receipt_id: receiptId },
    }).catch(() => { }));

    // Broadcast update to admin live-logs AND the session's teacher WebSocket
    const livePayload = {
      type: "attendance_update",
      student_email,
      student_name: studentUser.full_name || student_email.split('@')[0],
      roll_number: studentUser.student_id || studentUser.roll_number || studentUser.usn || null,
      session_id,
      subject: session.subject,
      status: "Present",
      verified_by: "qr",
      timestamp: timestamp.toISOString()
    };
    trackJob(notificationService.broadcastLiveLogs(livePayload).catch(console.error));
    if (session.teacher_id) {
      trackJob(notificationService.sendPersonalMessage(session.teacher_id.toLowerCase(), livePayload).catch(() => { }));
    }

    // Recalculate health score cache in background & invalidate analytics read cache
    cache.invalidateAnalyticsForUser(student_email);
    trackJob(calculateHealthScore(student_email).catch(console.error));

    res.json({
      status: "success",
      message: "Attendance marked successfully",
      receipt_id: receiptId,
      attendance_id: newRecord._id.toString(),
      subject: session.subject,
      room: session.room || null,
      timestamp: timestamp.toISOString(),
    });
  } catch (error) {
    if (error.code === 11000) {
      if (req.body?.session_id && mongoose.Types.ObjectId.isValid(req.body.session_id)) {
        await Session.updateOne({ _id: req.body.session_id }, { $inc: { 'telemetry.duplicate_attempts': 1 } }).catch(() => { });
      }
      return res.status(409).json({ detail: "Attendance already marked for this session", message: "Attendance already marked for this session" });
    }
    reportInternalError(res, error, 'Attendance');
  }
});

// In-memory rate-limiter and cooldown tracker for face verification attempts
const faceAttemptMap = new Map();

const checkFaceRateLimit = (userEmail) => {
  const now = Date.now();
  const userStats = faceAttemptMap.get(userEmail) || { attempts: [], failures: [] };

  userStats.attempts = userStats.attempts.filter(t => now - t < 15 * 60 * 1000);
  userStats.failures = userStats.failures.filter(t => now - t < 2 * 60 * 1000);

  if (userStats.failures.length >= 3) {
    return { allowed: false, message: "Too many failed verification attempts. Cooldown active for 2 minutes." };
  }

  if (userStats.attempts.length >= 5) {
    return { allowed: false, message: "Face verification rate limit exceeded. Please try again later." };
  }

  userStats.attempts.push(now);
  faceAttemptMap.set(userEmail, userStats);
  return { allowed: true };
};

const recordFaceFailure = (userEmail) => {
  const now = Date.now();
  const userStats = faceAttemptMap.get(userEmail) || { attempts: [now], failures: [] };
  userStats.failures.push(now);
  faceAttemptMap.set(userEmail, userStats);
};

// ─── POST /attendance/mark/face ───────────────────────────────────
router.post('/mark/face', authenticate, requireRole('student'), upload.single('image'), async (req, res) => {
  try {
    // 1. If an image file is uploaded (Flutter Mobile Flow)
    if (req.file && req.file.buffer) {
      const student_email = req.userEmail;

      // Rate limit check per user
      const rateCheck = checkFaceRateLimit(student_email);
      if (!rateCheck.allowed) {
        return res.status(429).json({ detail: rateCheck.message });
      }

      const { session_id } = req.body;

      if (typeof session_id !== 'string' || !mongoose.Types.ObjectId.isValid(session_id)) {
        return res.status(400).json({ detail: 'A valid active session is required.' });
      }
      const session = await Session.findOne({ _id: session_id, is_active: true });

      if (!session) {
        return res.status(400).json({ detail: "No active attendance session found" });
      }
      if (!isSessionAcceptingQr(session)) {
        return res.status(409).json({ detail: `Session is currently ${getEffectiveSessionStatus(session)} and not accepting check-ins.` });
      }

      const studentUser = await User.findOne({ email: student_email.toLowerCase() }, 'full_name email student_id roll_number usn college_id semester section account_status').lean();
      if (session.college_id && studentUser?.college_id && session.college_id !== studentUser.college_id) {
        return res.status(403).json({ detail: 'Cross-institution attendance registration is not permitted.' });
      }
      if (studentUser) {
        const eligFace = await evaluateAttendanceEligibility({ studentUser, session });
        if (!eligFace.allowed) {
          return res.status(eligFace.status || 403).json({ detail: eligFace.detail });
        }
      }

      const activeSessionId = session._id.toString();

      // Check for duplicate attendance FIRST
      const existing = await Attendance.findOne({
        student_email,
        session_id: activeSessionId
      });

      if (existing) {
        await Session.updateOne({ _id: session._id }, { $inc: { 'telemetry.duplicate_attempts': 1 } }).catch(() => { });
        return res.status(409).json({
          detail: "Attendance already marked for this session",
          message: "Attendance already marked for this session"
        });
      }

      // Forward to Python FastAPI AI microservice
      const faceStart = process.hrtime();
      const aiResult = await faceAiService.verifyFace(req.file.buffer, student_email);

      if (aiResult.status === 400) {
        return res.status(400).json({ detail: "Invalid or malformed image payload", matched: false });
      }

      if (aiResult.status === 413) {
        return res.status(413).json({ detail: "Uploaded image exceeds maximum size of 5MB", matched: false });
      }

      if (aiResult.status === 415) {
        return res.status(415).json({ detail: "Unsupported image file format", matched: false });
      }

      if (aiResult.status === 429) {
        return res.status(429).json({ detail: "Face verification rate limit exceeded. Please try again shortly.", matched: false });
      }

      if (aiResult.status === 503) {
        return res.status(503).json({ detail: "AI face recognition service is currently unavailable" });
      }

      if (aiResult.status === 504) {
        return res.status(504).json({ detail: "AI face recognition request timed out" });
      }

      if (aiResult.status === 422 || !aiResult.success || !aiResult.matched) {
        recordFaceFailure(student_email);
        await Session.updateOne({ _id: session._id }, { $inc: { 'telemetry.failed_verifications': 1 } }).catch(() => { });
        return res.status(422).json({
          detail: "Face verification failed",
          matched: false,
          confidence: aiResult.confidence || 0
        });
      }

      // Save Attendance in MongoDB
      const timestamp = new Date();
      const receiptId = `SF-FC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const newRecord = new Attendance({
        student_email,
        session_id: activeSessionId,
        college_id: session.college_id || studentUser?.college_id || undefined,
        subject: session.subject,
        semester: studentUser?.semester || undefined,
        receipt_id: receiptId,
        timestamp,
        status: "Present",
        verified_by: "face",
        confidence: aiResult.confidence
      });

      await newRecord.save();

      // Instrument successful face verification and attendance submission
      try {
        const faceDiff = process.hrtime(faceStart);
        const faceLatencySec = (faceDiff[0] * 1e9 + faceDiff[1]) / 1e9;
        faceRecognitionDuration.observe(
          { status: 'success', model_version: 'arcface-r100', lighting: req.body.lighting || 'normal' },
          faceLatencySec
        );
        aiInferenceDuration.observe(
          { pipeline_stage: 'feature_extraction', accelerator: 'cpu' },
          faceLatencySec
        );
        attendanceSubmissionsTotal.inc({
          status: 'success',
          method: 'face',
          college_id: (session && (session.college_id || session.institution_id)) || req.userCollege || 'default'
        });
      } catch (_) { }

      // Audit Log
      await auditLog(student_email, 'student', 'ATTENDANCE_MARKED', { method: 'face', session_id: activeSessionId, confidence: aiResult.confidence, receipt_id: receiptId }, req);

      trackJob(notificationService.createNotification(
        student_email,
        'Face Attendance Registered',
        `Verified Present for ${session.subject} via ArcFace (${receiptId}).`,
        'attendance',
        'Info',
        { session_id: activeSessionId, subject: session.subject, receipt_id: receiptId }
      ).catch(console.error));

      const { notifyAuthorizedGuardians } = require('../services/guardianService');
      trackJob(notifyAuthorizedGuardians(student_email, {
        title: 'Ward Classroom Attendance Recorded',
        message: `${studentUser?.full_name || 'Your ward'} was marked Present for ${session.subject} (classroom session).`,
        type: 'attendance',
        priority: 'Info',
        extraData: { session_id: activeSessionId, subject: session.subject, status: 'Present', receipt_id: receiptId },
      }).catch(() => { }));

      // Broadcast update to admin live-logs AND teacher WebSocket
      const faceLivePayload = {
        type: "attendance_update",
        student_email,
        student_name: studentUser?.full_name || student_email.split('@')[0],
        roll_number: studentUser?.student_id || studentUser?.roll_number || studentUser?.usn || null,
        session_id: activeSessionId,
        subject: session.subject,
        status: "Present",
        timestamp: timestamp.toISOString(),
        verified_by: "face",
        confidence: aiResult.confidence
      };
      trackJob(notificationService.broadcastLiveLogs(faceLivePayload).catch(console.error));
      if (session.teacher_id) {
        trackJob(notificationService.sendPersonalMessage(session.teacher_id.toLowerCase(), faceLivePayload).catch(() => { }));
      }

      // Recalculate health score & invalidate analytics read cache
      cache.invalidateAnalyticsForUser(student_email);
      trackJob(calculateHealthScore(student_email).catch(console.error));

      return res.json({
        status: "success",
        matched: true,
        confidence: aiResult.confidence,
        receipt_id: receiptId,
        attendance_id: newRecord._id.toString(),
        subject: session.subject,
        room: session.room || null,
        timestamp: timestamp.toISOString(),
        message: "Face attendance marked successfully"
      });
    }

    return res.status(400).json({ detail: 'A verified face image is required.' });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ detail: "Attendance already marked for this session", message: "Attendance already marked for this session" });
    }
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── POST /attendance/mark/face/kiosk ─────────────────────────────
// Teacher-authorized podium kiosk 1:1 biometric verification for a student in the teacher's active session.
router.post('/mark/face/kiosk', authenticate, requireRole(['teacher', 'admin', 'super_admin']), upload.single('image'), async (req, res) => {
  try {
    const { session_id, student_email: rawStudentEmail } = req.body || {};
    const student_email = typeof rawStudentEmail === 'string' ? rawStudentEmail.trim().toLowerCase() : '';
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ detail: 'A captured camera frame is required.' });
    }
    if (typeof session_id !== 'string' || !mongoose.Types.ObjectId.isValid(session_id)) {
      return res.status(400).json({ detail: 'A valid active session ID is required.' });
    }
    if (!student_email) {
      return res.status(400).json({ detail: 'Please select an enrolled student to verify at the kiosk.' });
    }

    const session = await Session.findOne({ _id: session_id, is_active: true });
    if (!session) {
      return res.status(404).json({ detail: 'Active session not found.' });
    }
    if (!isSessionAcceptingQr(session)) {
      return res.status(409).json({ detail: `Session is ${getEffectiveSessionStatus(session)} and not accepting kiosk check-ins.` });
    }
    const isAdmin = ['admin', 'super_admin'].includes(req.userRole.toLowerCase());
    if (!isAdmin && session.teacher_id.toLowerCase() !== req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'Forbidden: you can only operate kiosk verification for your own session.' });
    }

    const studentUser = await User.findOne(
      { email: student_email, role: 'student' },
      'email full_name student_id roll_number usn college_id semester section account_status biometric_registered'
    ).lean();
    if (!studentUser) {
      return res.status(404).json({ detail: 'Student not found.' });
    }
    if (session.college_id && studentUser.college_id && session.college_id !== studentUser.college_id) {
      return res.status(403).json({ detail: 'Cross-institution verification is prohibited.' });
    }
    const eligKiosk = await evaluateAttendanceEligibility({ studentUser, session });
    if (!eligKiosk.allowed) {
      return res.status(eligKiosk.status || 403).json({ detail: eligKiosk.detail });
    }

    const existing = await Attendance.findOne({ student_email, session_id });
    if (existing) {
      await Session.updateOne({ _id: session._id }, { $inc: { 'telemetry.duplicate_attempts': 1 } }).catch(() => { });
      return res.status(409).json({ detail: 'Attendance already marked for this student in this session.' });
    }

    const aiResult = await faceAiService.verifyFace(req.file.buffer, student_email);
    if (aiResult.status === 503 || aiResult.status === 504) {
      return res.status(aiResult.status).json({
        detail: `${aiResult.message}. You can record manual attendance instead.`,
        manual_fallback_recommended: true
      });
    }
    if (!aiResult.success || !aiResult.matched) {
      await Session.updateOne({ _id: session._id }, { $inc: { 'telemetry.failed_verifications': 1 } }).catch(() => { });
      return res.status(aiResult.status || 422).json({
        detail: aiResult.message || 'Face verification failed. Please retry in better lighting or use manual attendance.',
        matched: false,
        confidence: aiResult.confidence || 0,
        manual_fallback_recommended: true
      });
    }

    const timestamp = new Date();
    const receiptId = `SF-KS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const newRecord = await Attendance.create({
      student_email,
      session_id,
      college_id: session.college_id || studentUser.college_id || undefined,
      subject: session.subject,
      semester: studentUser.semester || undefined,
      receipt_id: receiptId,
      timestamp,
      status: 'Present',
      verified_by: 'kiosk',
      confidence: aiResult.confidence,
      marked_by: req.userEmail,
    });

    await auditLog(req.userEmail, req.userRole, 'KIOSK_FACE_VERIFY', {
      session_id,
      student_email,
      confidence: aiResult.confidence,
      receipt_id: receiptId,
    }, req);

    const kioskPayload = {
      type: 'attendance_update',
      student_email,
      student_name: studentUser.full_name,
      roll_number: studentUser.student_id || studentUser.roll_number || studentUser.usn || null,
      session_id,
      subject: session.subject,
      status: 'Present',
      verified_by: 'face',
      confidence: aiResult.confidence,
      timestamp: timestamp.toISOString(),
    };
    trackJob(notificationService.sendPersonalMessage(session.teacher_id.toLowerCase(), kioskPayload).catch(() => { }));
    trackJob(notificationService.createNotification(
      student_email,
      'Kiosk Face Attendance Registered',
      `Verified Present for ${session.subject} at classroom podium (${receiptId}).`,
      'attendance',
      'Info',
      { session_id, subject: session.subject, receipt_id: receiptId }
    ).catch(() => { }));

    const { notifyAuthorizedGuardians } = require('../services/guardianService');
    trackJob(notifyAuthorizedGuardians(student_email, {
      title: 'Ward Classroom Attendance Recorded',
      message: `${studentUser.full_name || 'Your ward'} was marked Present for ${session.subject} (classroom session).`,
      type: 'attendance',
      priority: 'Info',
      extraData: { session_id, subject: session.subject, status: 'Present', receipt_id: receiptId },
    }).catch(() => { }));

    cache.invalidateAnalyticsForUser(student_email);

    return res.json({
      status: 'success',
      matched: true,
      confidence: aiResult.confidence,
      receipt_id: receiptId,
      attendance_id: newRecord._id.toString(),
      student_name: studentUser.full_name,
      student_email,
      timestamp: timestamp.toISOString(),
      message: 'Kiosk face verification succeeded.',
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ detail: 'Attendance already marked for this session.' });
    }
    reportInternalError(res, error, 'Attendance:Kiosk');
  }
});

// ─── POST /attendance/mark/batch ──────────────────────────────────
// Teacher-controlled individual and bulk manual attendance with ownership, college isolation,
// finalisation lock, reason validation, edit history, and protected audit logging.
router.post('/mark/batch', authenticate, requireRole(['teacher', 'hod', 'principal', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { session_id, records, reason: batchReason } = req.body || {};
    if (typeof session_id !== 'string' || !mongoose.Types.ObjectId.isValid(session_id)) {
      return res.status(400).json({ detail: 'A valid session_id is required.' });
    }
    if (!Array.isArray(records) || records.length === 0 || records.length > 500) {
      return res.status(400).json({ detail: 'records must be a non-empty array (max 500 entries).' });
    }

    const session = await Session.findById(session_id).lean();
    if (!session) {
      return res.status(404).json({ detail: 'Session not found.' });
    }

    const role = (req.userRole || '').toLowerCase();
    const isAdmin = ['admin', 'super_admin', 'principal'].includes(role);
    if (!isAdmin && String(session.teacher_id || '').toLowerCase() !== req.userEmail.toLowerCase()) {
      await auditLog(req.userEmail, req.userRole, 'PERMISSION_DENIED', { session_id, endpoint: '/attendance/mark/batch' }, req);
      return res.status(403).json({ detail: 'Forbidden: you can only mark attendance for your own sessions.' });
    }

    const sessionStatus = getEffectiveSessionStatus(session);
    if (['finalised', 'cancelled'].includes(sessionStatus)) {
      return res.status(409).json({ detail: `Cannot modify attendance for a ${sessionStatus} session.` });
    }

    const actorUser = await User.findOne({ email: req.userEmail }, 'college_id').lean();
    if (!isAdmin && session.college_id && actorUser?.college_id && session.college_id !== actorUser.college_id) {
      return res.status(403).json({ detail: 'Forbidden: cross-institution modification denied.' });
    }

    const now = new Date();
    const updatedResults = [];
    const rejected = [];

    for (const item of records) {
      const normalizedStatus = normalizeManualStatus(item?.status);
      if (!normalizedStatus) {
        rejected.push({ item, reason: `Unsupported attendance status: ${item?.status}` });
        continue;
      }

      let studentQuery = null;
      if (typeof item.student_email === 'string' && item.student_email.trim()) {
        studentQuery = { email: item.student_email.trim().toLowerCase(), role: 'student' };
      } else if (typeof item.student_id === 'string' && mongoose.Types.ObjectId.isValid(item.student_id)) {
        studentQuery = { _id: item.student_id, role: 'student' };
      } else if (typeof item.usn === 'string' && item.usn.trim()) {
        const cleanId = item.usn.trim();
        studentQuery = { $or: [{ usn: cleanId }, { student_id: cleanId }, { roll_number: cleanId }], role: 'student' };
      } else if (typeof item.student_id === 'string' && item.student_id.trim()) {
        const cleanId = item.student_id.trim();
        studentQuery = { $or: [{ student_id: cleanId }, { usn: cleanId }, { roll_number: cleanId }], role: 'student' };
      }

      if (!studentQuery) {
        rejected.push({ item, reason: 'Missing student identifier.' });
        continue;
      }

      const student = await User.findOne(studentQuery, 'email full_name college_id semester').lean();
      if (!student) {
        rejected.push({ item, reason: 'Student not found.' });
        continue;
      }
      if (session.college_id && student.college_id && session.college_id !== student.college_id) {
        rejected.push({ email: student.email, reason: 'Cross-institution student rejected.' });
        continue;
      }

      const studentEmail = student.email.toLowerCase();
      const existing = await Attendance.findOne({ student_email: studentEmail, session_id });
      if (existing && existing.is_finalised) {
        rejected.push({ email: studentEmail, reason: 'Record is already finalised.' });
        continue;
      }

      const itemReason = (typeof item.reason === 'string' && item.reason.trim())
        ? item.reason.trim().slice(0, 500)
        : (typeof batchReason === 'string' && batchReason.trim() ? batchReason.trim().slice(0, 500) : 'Manual faculty entry');

      const sensitiveOverride = existing && existing.status !== normalizedStatus && ['Absent', 'Excused', 'Excused absence', 'Approved leave', 'Medical leave'].includes(normalizedStatus);
      if (sensitiveOverride && (!itemReason || itemReason === 'Manual faculty entry')) {
        // Require explicit reason when overriding an existing recorded status to Absent/Excused/Leave
        rejected.push({ email: studentEmail, reason: 'A reason is required when overriding an existing attendance status.' });
        continue;
      }

      const prevStatus = existing ? existing.status : 'Unmarked';
      const receiptId = existing?.receipt_id || `SF-MN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      await Attendance.updateOne(
        { student_email: studentEmail, session_id },
        {
          $set: {
            college_id: session.college_id || student.college_id || undefined,
            subject: session.subject,
            semester: student.semester || session.semester || undefined,
            receipt_id: receiptId,
            status: normalizedStatus,
            verified_by: 'manual',
            marked_by: req.userEmail,
            previous_status: prevStatus,
            reason: itemReason,
            remarks: itemReason,
            updated_at: now,
          },
          $setOnInsert: {
            timestamp: now,
          },
          $push: {
            edit_history: {
              previous_status: prevStatus,
              updated_status: normalizedStatus,
              actor_email: req.userEmail,
              reason: itemReason,
              timestamp: now,
            },
          },
        },
        { upsert: true }
      );

      cache.invalidateAnalyticsForUser(studentEmail);
      updatedResults.push({
        student_email: studentEmail,
        previous_status: prevStatus,
        updated_status: normalizedStatus,
        reason: itemReason,
      });

      trackJob(notificationService.createNotification(
        studentEmail,
        'Attendance Updated',
        `${session.subject}: status recorded as ${normalizedStatus} by ${req.userEmail}.`,
        'attendance',
        'Info',
        { session_id, status: normalizedStatus }
      ).catch(() => { }));

      const { notifyAuthorizedGuardians } = require('../services/guardianService');
      const isAlertStatus = ['Absent', 'Late'].includes(normalizedStatus);
      trackJob(notifyAuthorizedGuardians(studentEmail, {
        title: isAlertStatus ? `Ward Marked ${normalizedStatus}` : 'Ward Attendance Updated',
        message: `${student.full_name || 'Your ward'}: ${session.subject} classroom session recorded as ${normalizedStatus}.`,
        type: 'attendance',
        priority: isAlertStatus ? 'High' : 'Info',
        extraData: { session_id, subject: session.subject, status: normalizedStatus },
      }).catch(() => { }));
    }

    await auditLog(req.userEmail, req.userRole, records.length > 1 ? 'BULK_ATTENDANCE' : 'MANUAL_ATTENDANCE', {
      session_id,
      subject: session.subject,
      updated_count: updatedResults.length,
      rejected_count: rejected.length,
      changes: updatedResults.slice(0, 25),
    }, req);

    notificationService.sendPersonalMessage(String(session.teacher_id).toLowerCase(), {
      type: 'attendance_update',
      session_id,
      subject: session.subject,
      verified_by: 'manual',
      timestamp: now.toISOString(),
    }).catch(() => { });

    return res.json({
      success: rejected.length === 0,
      updated_count: updatedResults.length,
      failed_count: rejected.length,
      updated: updatedResults,
      rejected,
    });
  } catch (error) {
    reportInternalError(res, error, 'Attendance:BatchMark');
  }
});

// ─── GET /attendance/dashboard ────────────────────────────────────
// Central student attendance intelligence metrics (real DB-driven)
router.get('/dashboard', authenticate, async (req, res) => {
  try {
    const email = req.userEmail;
    const summary = await getStudentAttendanceSummary(email);
    if (!summary) return res.status(404).json({ detail: 'User not found' });

    // Persist updated health score cache in background
    trackJob(AttendanceAnalytics.findOneAndUpdate(
      { student_email: email.toLowerCase() },
      {
        student_email: email.toLowerCase(),
        health_score: summary.health_score,
        standing: summary.standing,
        consecutive_absences: summary.risk?.consecutiveAbsences || 0,
        late_arrivals_count: summary.total_late || 0,
        last_calculated: new Date()
      },
      { upsert: true }
    ).catch(() => { }));

    res.json(summary);
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/command-center ───────────────────────────────
// Centralized command center dashboard (strictly scoped to own classes for teachers)
router.get('/command-center', authenticate, requireRole(['admin', 'teacher']), async (req, res) => {
  try {
    const role = (req.userRole || '').toLowerCase();
    if (role === 'teacher') {
      const ctx = await resolveTeacherContext(req.userEmail);
      const students = ctx ? await getAuthorisedStudentsForTeacher(ctx) : [];
      const emails = students.map((s) => s.email.toLowerCase());
      const sessionIds = (ctx?.teacherSessions || []).map((s) => s._id.toString());
      const [totals] = emails.length
        ? await AttendanceAnalytics.aggregate([
          { $match: { student_email: { $in: emails } } },
          {
            $group: {
              _id: null,
              avgHealth: { $avg: '$health_score' },
              criticalCount: { $sum: { $cond: [{ $lt: ['$health_score', 60] }, 1, 0] } },
              warningCount: {
                $sum: {
                  $cond: [
                    { $and: [{ $gte: ['$health_score', 60] }, { $lt: ['$health_score', 75] }] },
                    1,
                    0
                  ]
                }
              }
            }
          }
        ])
        : [null];
      const activeSessionsCount = (ctx?.teacherSessions || []).filter((s) => s.is_active).length;
      return res.json({
        average_attendance: totals && totals.avgHealth != null ? Math.round(totals.avgHealth) : 0,
        total_students: students.length,
        active_sessions: activeSessionsCount,
        total_sessions: sessionIds.length,
        critical_students: (totals && totals.criticalCount) || 0,
        warning_students: (totals && totals.warningCount) || 0,
      });
    }

    // Admin view scoped to institution
    const tenant = await resolveAdminTenant(req);
    const [tenantStudents, tenantFaculty] = await Promise.all([
      User.find(buildTenantUserFilter(tenant, { role: 'student' }), 'email').lean(),
      User.find(buildTenantUserFilter(tenant, { role: { $in: ['teacher', 'faculty'] } }), 'email').lean(),
    ]);
    const studentEmails = tenantStudents.map((s) => s.email.toLowerCase());
    const facultyEmails = tenantFaculty.map((f) => f.email.toLowerCase());
    const analyticsMatch = studentEmails.length > 0 ? { student_email: { $in: studentEmails } } : (tenant.isSuperAdmin && !tenant.collegeId ? {} : { _id: null });
    const sessionMatch = facultyEmails.length > 0 ? { is_active: true, teacher_id: { $in: facultyEmails } } : (tenant.isSuperAdmin && !tenant.collegeId ? { is_active: true } : { _id: null });

    const [[totals], activeSessionsCount] = await Promise.all([
      AttendanceAnalytics.aggregate([
        { $match: analyticsMatch },
        {
          $group: {
            _id: null,
            avgHealth: { $avg: '$health_score' },
            criticalCount: { $sum: { $cond: [{ $lt: ['$health_score', 60] }, 1, 0] } },
            warningCount: {
              $sum: {
                $cond: [
                  { $and: [{ $gte: ['$health_score', 60] }, { $lt: ['$health_score', 75] }] },
                  1,
                  0
                ]
              }
            }
          }
        }
      ]),
      Session.countDocuments(sessionMatch)
    ]);
    const totalStudents = tenantStudents.length;

    const criticalCount = (totals && totals.criticalCount) || 0;
    const warningCount = (totals && totals.warningCount) || 0;
    const avgHealth = totals && totals.avgHealth != null ? Math.round(totals.avgHealth) : null;

    res.json({
      average_attendance: avgHealth,
      total_students: totalStudents,
      active_sessions: activeSessionsCount,
      critical_students: criticalCount,
      warning_students: warningCount
    });
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/live-monitor ─────────────────────────────────
router.get('/live-monitor', authenticate, requireRole(['admin', 'teacher', 'hod', 'principal', 'management', 'super_admin']), async (req, res) => {
  try {
    const role = (req.userRole || '').toLowerCase();
    const sessionFilter = { is_active: true };
    if (role === 'teacher') {
      sessionFilter.teacher_id = new RegExp(`^${req.userEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    } else if (role !== 'super_admin') {
      const tenant = await resolveAdminTenant(req);
      if (tenant.collegeId) {
        sessionFilter.college_id = tenant.collegeId;
      } else {
        sessionFilter._id = null;
      }
    }
    const activeSessions = await Session.find(sessionFilter).lean();

    const sessionIds = activeSessions.map((session) => session._id.toString());

    // One grouped tally + one user lookup replace three queries per session.
    const [attendanceCounts, teachers] = await Promise.all([
      Attendance.aggregate([
        { $match: { session_id: { $in: sessionIds } } },
        {
          $group: {
            _id: '$session_id',
            presentCount: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
            faceCount: { $sum: { $cond: [{ $eq: ['$verified_by', 'face'] }, 1, 0] } }
          }
        }
      ]),
      User.find(
        { email: { $in: activeSessions.map((session) => session.teacher_id) } },
        'email full_name'
      ).lean()
    ]);

    const countsBySession = new Map(attendanceCounts.map((row) => [row._id, row]));
    const teacherByEmail = new Map(teachers.map((teacher) => [teacher.email, teacher]));

    const sessionsTelemetry = [];
    for (const session of activeSessions) {
      const counts = countsBySession.get(session._id.toString());
      const presentCount = (counts && counts.presentCount) || 0;
      const faceCount = (counts && counts.faceCount) || 0;

      const teacher = teacherByEmail.get(session.teacher_id);

      sessionsTelemetry.push({
        session_id: session._id.toString(),
        subject: session.subject,
        teacher_name: teacher ? teacher.full_name : session.teacher_id,
        students_present: presentCount,
        face_scans: faceCount,
        duration: session.duration,
        status: getEffectiveSessionStatus(session),
        start_time: session.start_time
      });
    }

    res.json(sessionsTelemetry);
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/risk-analysis ────────────────────────────────
router.get('/risk-analysis', authenticate, requireRole(['admin', 'teacher', 'hod', 'principal', 'management', 'super_admin']), async (req, res) => {
  try {
    const role = (req.userRole || '').toLowerCase();
    const riskType = req.query.type || 'below_75'; // below_75, below_60, frequent_late
    let filter = {};

    if (riskType === 'below_60') {
      filter = { health_score: { $lt: 60 } };
    } else if (riskType === 'frequent_late') {
      filter = { late_arrivals_count: { $gte: 3 } };
    } else {
      filter = { health_score: { $gte: 60, $lt: 75 } }; // default: below 75 warning
    }

    if (role === 'teacher') {
      const ctx = await resolveTeacherContext(req.userEmail);
      const students = ctx ? await getAuthorisedStudentsForTeacher(ctx) : [];
      filter.student_email = { $in: students.map((s) => s.email.toLowerCase()) };
    } else if (role !== 'super_admin') {
      const tenant = await resolveAdminTenant(req);
      const tenantStudents = await User.find(buildTenantUserFilter(tenant, { role: 'student' }), 'email').lean();
      filter.student_email = { $in: tenantStudents.map((s) => s.email.toLowerCase()) };
    }

    const analytics = await AttendanceAnalytics.find(filter)
      .limit(500)
      .lean();

    const students = await User.find(
      { email: { $in: analytics.map((record) => record.student_email) } },
      'email full_name usn student_id department semester'
    ).lean();
    const studentByEmail = new Map(students.map((student) => [student.email, student]));

    const riskStudentsList = [];
    for (const record of analytics) {
      const student = studentByEmail.get(record.student_email);
      if (student) {
        riskStudentsList.push({
          name: student.full_name,
          email: student.email,
          usn: student.usn || student.student_id,
          department: student.department || 'Computer Science',
          semester: student.semester || '6th',
          health_score: record.health_score,
          standing: record.standing,
          lates: record.late_arrivals_count
        });
      }
    }

    res.json(riskStudentsList);
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/heatmap ──────────────────────────────────────
router.get('/heatmap', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const daysCount = Math.min(365, Math.max(7, parseInt(req.query.days || '30', 10)));
    const user = await User.findOne({ email }, 'college_id college').lean();
    const Holiday = require('../models/Holiday');
    const holidayFilter = user?.college_id
      ? { $or: [{ college_id: String(user.college_id) }, { college_id: null }, { college_id: { $exists: false } }] }
      : { $or: [{ college_id: null }, { college_id: { $exists: false } }] };

    const [checkins, holidays, approvedLeaves] = await Promise.all([
      Attendance.find({ student_email: email }).lean(),
      Holiday.find(holidayFilter).lean(),
      Leave.find({ user_id: email, status: 'Approved' }, 'start_date end_date category').lean(),
    ]);

    const holidayMap = new Map();
    for (const h of holidays) {
      const k = toDateKey(h.date);
      if (k) holidayMap.set(k, h.title || 'Institutional Holiday');
    }

    const leaveDateSet = new Set();
    for (const lv of approvedLeaves) {
      if (!lv.start_date || !lv.end_date) continue;
      const cur = new Date(`${String(lv.start_date).slice(0, 10)}T00:00:00.000Z`);
      const end = new Date(`${String(lv.end_date).slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime())) continue;
      let guard = 0;
      while (cur <= end && guard < 90) {
        leaveDateSet.add(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
        guard++;
      }
    }

    const dateCounts = {};
    const dateStatuses = {};

    for (const c of checkins) {
      if (!c.timestamp) continue;
      const dateStr = new Date(c.timestamp).toISOString().split('T')[0];
      const st = (c.status || '').toLowerCase();
      if (!dateStatuses[dateStr]) dateStatuses[dateStr] = { present: 0, absent: 0, late: 0, excused: 0 };
      if (st === 'cancelled' || st === 'cancelled session') continue;
      if (st === 'absent') {
        dateStatuses[dateStr].absent += 1;
        if (!(dateStr in dateCounts)) dateCounts[dateStr] = 0;
        continue;
      }
      if (st === 'late') dateStatuses[dateStr].late += 1;
      else if (st.includes('excused') || st.includes('leave')) dateStatuses[dateStr].excused += 1;
      else dateStatuses[dateStr].present += 1;
      dateCounts[dateStr] = (dateCounts[dateStr] || 0) + 1;
    }

    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const now = new Date();
    const heatmap = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const iso = d.toISOString().split('T')[0];
      const dow = d.getUTCDay();
      const count = dateCounts[iso] || 0;
      const intensity = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4;
      const ds = dateStatuses[iso] || { present: 0, absent: 0, late: 0, excused: 0 };
      const holidayTitle = holidayMap.get(iso) || null;
      const isLeave = leaveDateSet.has(iso);
      let day_status = 'unrecorded';
      if (holidayTitle) day_status = 'holiday';
      else if (isLeave) day_status = 'approved_leave';
      else if (ds.absent > 0 && count === 0) day_status = 'absent';
      else if (ds.late > 0 && ds.present === 0) day_status = 'late';
      else if (count > 0) day_status = 'present';
      else if (dow === 0) day_status = 'non_teaching';

      heatmap.push({
        day: dayLabels[dow],
        date: iso,
        count,
        intensity,
        day_status,
        holiday_title: holidayTitle,
        breakdown: ds,
      });
    }

    const totalCheckins = heatmap.reduce((s, d) => s + d.count, 0);
    const activeDays = heatmap.filter((d) => d.count > 0).length;

    res.json({
      ...dateCounts,
      heatmap,
      total_checkins: totalCheckins,
      active_days: activeDays,
    });
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/report/generate ──────────────────────────────
router.get('/report/generate', authenticate, async (req, res) => {
  try {
    const format = req.query.format || 'csv';
    const email = req.userEmail;
    const user = await User.findOne({ email }).lean();
    if (!user) return res.status(404).json({ detail: "User not found" });

    // Fetch student check-ins
    const records = await Attendance.find({ student_email: email }).lean();
    const reportSessions = await Session.find(
      { _id: { $in: records.map((record) => record.session_id) } },
      'subject'
    ).lean();
    const reportSubjectBySessionId = new Map(
      reportSessions.map((session) => [session._id.toString(), session.subject])
    );

    if (format === 'csv') {
      res.setHeader('Content-disposition', 'attachment; filename=attendance_ledger.csv');
      res.set('Content-Type', 'text/csv');

      const lines = ['Date,Time,Subject,Verified By,Status'];
      for (const rec of records) {
        const dateStr = rec.timestamp.toISOString().split('T')[0];
        const timeStr = rec.timestamp.toISOString().split('T')[1].substring(0, 5);
        lines.push([dateStr, timeStr, reportSubjectBySessionId.get(rec.session_id) || 'Class', rec.verified_by, rec.status].map(csvCell).join(','));
      }
      return res.send(lines.join('\n'));
    } else if (format === 'excel') {
      // Stream tab-separated spreadsheet which opens in Excel directly
      res.setHeader('Content-disposition', 'attachment; filename=attendance_ledger.xls');
      res.set('Content-Type', 'application/vnd.ms-excel');

      const lines = ['Date\tTime\tSubject\tVerified By\tStatus'];
      for (const rec of records) {
        const dateStr = rec.timestamp.toISOString().split('T')[0];
        const timeStr = rec.timestamp.toISOString().split('T')[1].substring(0, 5);
        lines.push([dateStr, timeStr, reportSubjectBySessionId.get(rec.session_id) || 'Class', rec.verified_by, rec.status].map(csvCell).join('\t'));
      }
      return res.send(lines.join('\n'));
    } else {
      // Stream simple report metadata
      res.json({
        student: user.full_name,
        email: user.email,
        records_count: records.length,
        status: "verified"
      });
    }
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/audit-logs ───────────────────────────────────
router.get('/audit-logs', authenticate, requireRole(['admin', 'super_admin']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = (tenant.isSuperAdmin && !tenant.collegeId)
      ? {}
      : (tenant.collegeId ? { college_id: tenant.collegeId } : { _id: null });
    const logs = await AttendanceAuditLog.find(filter).sort({ timestamp: -1 }).limit(100).lean();
    res.json(logs);
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/student/:email & /attendance/history/:email ──
router.get(['/student/:email', '/history/:email'], authenticate, async (req, res) => {
  try {
    const email = req.params.email.trim().toLowerCase();
    if (!(await canReadStudentAttendance(req, email))) {
      return res.status(403).json({ detail: 'Forbidden: cannot access this student attendance.' });
    }
    const history = await getStudentAttendanceHistory(email, req.query);
    if (!history) {
      return res.status(404).json({ detail: 'Student not found.' });
    }
    res.json(history);
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── GET /attendance/student/analytics/:email & /attendance/analytics/:email ──
router.get(['/student/analytics/:email', '/analytics/:email'], authenticate, async (req, res) => {
  try {
    const email = req.params.email.trim().toLowerCase();
    if (!(await canReadStudentAttendance(req, email))) {
      return res.status(403).json({ detail: 'Forbidden: cannot access this student analytics.' });
    }
    const target = req.query.target != null ? Number(req.query.target) : undefined;
    const summary = await getStudentAttendanceSummary(email, { targetPercentage: target });
    if (!summary) {
      return res.status(404).json({ detail: 'Student not found.' });
    }

    res.json({
      overall_percentage: summary.overall_attendance ?? 0,
      has_records: summary.total_conducted > 0,
      total_present: summary.total_present,
      total_conducted: summary.total_conducted,
      total_missed: summary.total_missed,
      total_late: summary.total_late,
      total_excused: summary.total_excused,
      total_cancelled: summary.total_cancelled,
      health_score: summary.health_score,
      standing: summary.standing,
      eligible: summary.eligible,
      biometric_accuracy: summary.biometric_accuracy,
      policy: summary.policy,
      subjects: summary.subjects,
      weekly_trends: summary.weekly_trends,
      monthly_trends: summary.monthly_trends,
      streak: summary.streak,
      forecast: summary.forecast,
      risk: summary.risk,
      risk_alerts: summary.risk_alerts,
      predictions: {
        semester_projection: summary.forecast.maxPossiblePercentage ?? summary.overall_attendance ?? null,
        trend_direction: summary.risk.trendDirection,
        risk_level: summary.risk.riskLevel,
        missable_classes: summary.forecast.allowableAbsences,
        classes_needed: summary.forecast.classesNeeded,
      },
      personal_insights: summary.risk.recommendations.map((text) => ({ text, type: 'info' })),
      last_synced_at: summary.last_synced_at,
    });
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── POST /attendance/forecast/simulate ───────────────────────────
router.post('/forecast/simulate', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const summary = await getStudentAttendanceSummary(email);
    if (!summary) return res.status(404).json({ detail: 'Student not found.' });

    const target = req.body?.target != null ? Number(req.body.target) : summary.policy.minPercentage;
    const attendUpcoming = Math.max(0, Math.min(500, parseInt(req.body?.attend_upcoming ?? '0', 10) || 0));
    const missUpcoming = Math.max(0, Math.min(500, parseInt(req.body?.miss_upcoming ?? '0', 10) || 0));
    const subjectName = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : null;

    let baseAttended = summary.total_present;
    let baseConducted = summary.total_conducted;
    if (subjectName && subjectName !== 'all') {
      const sub = summary.subjects.find((s) => s.subject.toLowerCase() === subjectName.toLowerCase());
      if (sub) {
        baseAttended = sub.attended;
        baseConducted = sub.conducted;
      } else {
        baseAttended = 0;
        baseConducted = 0;
      }
    }

    const simulation = simulateScenario({
      attended: baseAttended,
      conducted: baseConducted,
      attendUpcoming,
      missUpcoming,
      target,
    });

    res.json({
      success: true,
      scope: subjectName || 'overall',
      current: { attended: baseAttended, conducted: baseConducted },
      simulation,
    });
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── POST /attendance/disputes/upload-evidence ───────────────────
const path = require('path');
const fs = require('fs');
const disputeDocsDir = path.resolve(__dirname, '../../../data/dispute_docs');
fs.mkdirSync(disputeDocsDir, { recursive: true });

function detectDisputeDocExt(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf.slice(0, 4).toString('ascii') === '%PDF') return '.pdf';
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return '.jpg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return '.png';
  if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}

router.post('/disputes/upload-evidence', authenticate, requireRole(['student', 'parent']), upload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ detail: 'Evidence file is required (PDF, JPEG, PNG, or WebP, max 5MB).' });
    }
    const ext = detectDisputeDocExt(req.file.buffer);
    if (!ext) {
      return res.status(400).json({ detail: 'Unsupported evidence format. Allowed: PDF, JPEG, PNG, WebP.' });
    }
    const storedName = `dispute_${crypto.randomUUID()}${ext}`;
    fs.writeFileSync(path.join(disputeDocsDir, storedName), req.file.buffer);
    res.status(201).json({
      success: true,
      evidence_url: `/attendance/disputes/evidence/${storedName}`,
      evidence_name: path.basename(req.file.originalname || storedName).slice(0, 120),
    });
  } catch (error) {
    reportInternalError(res, error, 'Attendance:DisputeUpload');
  }
});

router.get('/disputes/evidence/:filename', authenticate, async (req, res) => {
  try {
    const safeName = path.basename(req.params.filename || '');
    if (!/^dispute_[a-f0-9-]+\.(pdf|jpg|png|webp)$/i.test(safeName)) {
      return res.status(400).json({ detail: 'Invalid evidence reference.' });
    }
    const evUrl = `/attendance/disputes/evidence/${safeName}`;
    const dispute = await AttendanceDispute.findOne({ evidence_url: evUrl }).lean();
    const role = (req.userRole || '').toLowerCase();
    const isOwner = dispute && dispute.student_email.toLowerCase() === req.userEmail.toLowerCase();
    const isStaff = ['teacher', 'hod', 'principal', 'management', 'admin', 'super_admin'].includes(role);
    let isAuthorized = Boolean(isOwner);
    if (!isAuthorized && isStaff) {
      if (role === 'super_admin') isAuthorized = true;
      else if (dispute) {
        const tenant = await resolveAdminTenant(req);
        isAuthorized = isSameTenant(tenant, { college_id: dispute.college_id });
      }
    }
    if (!isAuthorized) {
      return res.status(403).json({ detail: 'Forbidden: you do not have access to this evidence.' });
    }
    const filePath = path.join(disputeDocsDir, safeName);
    if (!fs.existsSync(filePath)) return res.status(404).json({ detail: 'Evidence file not found.' });
    res.sendFile(filePath);
  } catch (error) {
    reportInternalError(res, error, 'Attendance:DisputeEvidence');
  }
});

// ─── POST /attendance/disputes ────────────────────────────────────
router.post('/disputes', authenticate, requireRole(['student', 'parent']), async (req, res) => {
  try {
    const { session_id, reason, reason_category, requested_status, subject, attendance_id, evidence_url, evidence_name, save_as_draft } = req.body;
    if (!session_id || !reason || String(reason).trim().length < 5) {
      return res.status(400).json({ detail: 'session_id and a detailed reason (min 5 chars) are required.' });
    }
    const isDraft = save_as_draft === true || String(req.body?.status || '').toLowerCase() === 'draft';
    let studentEmail = req.userEmail.toLowerCase();
    if ((req.userRole || '').toLowerCase() === 'parent') {
      if (!req.body.student_email) {
        return res.status(400).json({ detail: 'student_email is required when submitting as a guardian.' });
      }
      studentEmail = String(req.body.student_email).trim().toLowerCase();
      const { authorizeWardAccess } = require('../services/guardianService');
      const authz = await authorizeWardAccess(req, studentEmail, 'submit_dispute');
      if (!authz.allowed) {
        return res.status(403).json({ detail: authz.reason });
      }
    }

    const user = await User.findOne({ email: studentEmail }, 'college_id college').lean();
    const policy = await getInstitutionPolicy(user);

    // Check institutional submission deadline if session exists
    if (!isDraft && mongoose.Types.ObjectId.isValid(session_id)) {
      const sess = await Session.findById(session_id, 'start_time subject').lean();
      if (sess?.start_time && policy.disputeDeadlineDays > 0) {
        const ageDays = (Date.now() - new Date(sess.start_time).getTime()) / 86400000;
        if (ageDays > policy.disputeDeadlineDays) {
          return res.status(400).json({
            detail: `Correction requests must be submitted within ${policy.disputeDeadlineDays} days of the class session.`
          });
        }
      }
    }

    if (!isDraft) {
      const existing = await AttendanceDispute.findOne({
        student_email: studentEmail,
        session_id: String(session_id),
        status: { $in: ['Pending', 'Under Review'] }
      });
      if (existing) {
        return res.status(409).json({ detail: 'A pending correction request already exists for this session.' });
      }
    }

    const validCategories = new Set([
      'facial_recognition_failure', 'qr_scanning_failure', 'incorrect_absence',
      'incorrect_late_marking', 'network_failure', 'faculty_recording_error',
      'institutional_activity', 'technical_issue', 'other'
    ]);
    const category = validCategories.has(reason_category) ? reason_category : 'other';

    const deadlineDays = Number(policy.disputeDeadlineDays || 14);
    const deadlineAt = new Date(Date.now() + Math.min(30, Math.max(1, deadlineDays)) * 86400000);
    const initialStatus = isDraft ? 'Draft' : 'Pending';

    const dispute = await AttendanceDispute.create({
      student_email: studentEmail,
      session_id: String(session_id),
      attendance_id: attendance_id || undefined,
      college_id: user?.college_id || req.userCollege || undefined,
      subject: subject || undefined,
      reason_category: category,
      reason: String(reason).trim().slice(0, 1000),
      requested_status: ['Present', 'Excused', 'Late'].includes(requested_status) ? requested_status : 'Present',
      evidence_url: typeof evidence_url === 'string' && /^(\/static\/|\/attendance\/disputes\/evidence\/|https:\/\/)/i.test(evidence_url) ? evidence_url : undefined,
      evidence_name: typeof evidence_name === 'string' ? evidence_name.slice(0, 150) : undefined,
      status: initialStatus,
      deadline_at: deadlineAt,
      audit_trail: [{
        status: initialStatus,
        actor: req.userEmail,
        role: req.userRole,
        note: isDraft ? 'Correction draft saved' : 'Correction request submitted',
        timestamp: new Date()
      }]
    });

    if (!isDraft) {
      await auditLog(req.userEmail, req.userRole, 'DISPUTE_SUBMITTED', { dispute_id: dispute._id.toString(), session_id, category }, req);
      trackJob(notificationService.createNotification(
        studentEmail,
        'Correction Request Submitted',
        `Your attendance correction request for ${subject || session_id} has been submitted for faculty review.`,
        'attendance',
        'Info',
        { dispute_id: dispute._id.toString(), session_id }
      ).catch(console.error));
    }

    res.status(201).json({ success: true, id: dispute._id.toString(), dispute: { ...dispute.toObject(), id: dispute._id.toString() } });
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── PATCH /attendance/disputes/:id (edit Draft or submit Draft) ────
router.patch('/disputes/:id', authenticate, requireRole(['student', 'parent']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: 'Invalid correction request ID.' });
    }
    const dispute = await AttendanceDispute.findById(id);
    if (!dispute) return res.status(404).json({ detail: 'Correction request not found.' });
    if (req.userRole === 'student' && dispute.student_email.toLowerCase() !== req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'Forbidden: cannot modify another student\'s correction request.' });
    }
    if (!['Draft', 'Clarification'].includes(dispute.status)) {
      return res.status(400).json({ detail: `Cannot edit correction request in "${dispute.status}" status.` });
    }
    const submitNow = req.body?.submit === true || String(req.body?.status || '').toLowerCase() === 'pending';
    const nextStatus = dispute.status === 'Draft' ? (submitNow ? 'Pending' : 'Draft') : 'Pending';
    if (typeof req.body?.reason === 'string' && req.body.reason.trim().length >= 5) {
      dispute.reason = req.body.reason.trim().slice(0, 1000);
    }
    if (['Present', 'Excused', 'Late'].includes(req.body?.requested_status)) {
      dispute.requested_status = req.body.requested_status;
    }
    if (typeof req.body?.evidence_url === 'string' && /^(\/static\/|\/attendance\/disputes\/evidence\/|https:\/\/)/i.test(req.body.evidence_url)) {
      dispute.evidence_url = req.body.evidence_url;
      if (typeof req.body.evidence_name === 'string') dispute.evidence_name = req.body.evidence_name.slice(0, 150);
    }
    dispute.status = nextStatus;
    dispute.updated_at = new Date();
    dispute.audit_trail = dispute.audit_trail || [];
    dispute.audit_trail.push({
      status: nextStatus,
      actor: req.userEmail,
      role: req.userRole,
      note: submitNow ? 'Correction draft submitted for review' : 'Correction request updated',
      timestamp: new Date(),
    });
    await dispute.save();
    res.json({ success: true, dispute: { ...dispute.toObject(), id: dispute._id.toString() } });
  } catch (error) {
    reportInternalError(res, error, 'Attendance:DisputeUpdate');
  }
});

// ─── PATCH /attendance/disputes/:id/withdraw ──────────────────────
router.patch('/disputes/:id/withdraw', authenticate, requireRole(['student', 'parent']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: 'Invalid correction request ID.' });
    }
    const dispute = await AttendanceDispute.findById(id);
    if (!dispute) return res.status(404).json({ detail: 'Correction request not found.' });
    if (req.userRole === 'student' && dispute.student_email.toLowerCase() !== req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'Forbidden: cannot withdraw another student\'s correction request.' });
    }
    if (!['Draft', 'Pending', 'Under Review', 'Clarification'].includes(dispute.status)) {
      return res.status(400).json({ detail: `Cannot withdraw correction request in "${dispute.status}" status.` });
    }
    dispute.status = 'Withdrawn';
    dispute.updated_at = new Date();
    dispute.audit_trail = dispute.audit_trail || [];
    dispute.audit_trail.push({
      status: 'Withdrawn',
      actor: req.userEmail,
      role: req.userRole,
      note: 'Withdrawn by student',
      timestamp: new Date(),
    });
    await dispute.save();
    res.json({ success: true, status: dispute.status, dispute: { ...dispute.toObject(), id: dispute._id.toString() } });
  } catch (error) {
    reportInternalError(res, error, 'Attendance:DisputeWithdraw');
  }
});

// ─── GET /attendance/disputes ─────────────────────────────────────
router.get('/disputes', authenticate, async (req, res) => {
  try {
    const role = (req.userRole || '').toLowerCase();
    let filter = {};
    if (role === 'student') {
      filter = { student_email: req.userEmail.toLowerCase() };
    } else if (role === 'parent') {
      const { getAuthorizedWards } = require('../services/guardianService');
      const wards = await getAuthorizedWards(req.userEmail);
      const wardEmails = wards.map((w) => w.email.toLowerCase());
      if (wardEmails.length === 0) return res.json({ disputes: [] });
      filter = { student_email: { $in: wardEmails } };
    } else if (role === 'teacher') {
      const ctx = await resolveTeacherContext(req.userEmail);
      const sessionIds = (ctx?.teacherSessions || []).map((s) => s._id.toString());
      const subjects = ctx?.subjects || [];
      const students = ctx ? await getAuthorisedStudentsForTeacher(ctx) : [];
      const studentEmails = students.map((s) => s.email.toLowerCase());
      if (ctx?.teacher?.college_id) {
        filter.college_id = ctx.teacher.college_id;
      }
      const orClauses = [];
      if (sessionIds.length) orClauses.push({ session_id: { $in: sessionIds } });
      if (subjects.length) orClauses.push({ subject: { $in: subjects } });
      if (studentEmails.length) orClauses.push({ student_email: { $in: studentEmails } });
      if (orClauses.length === 0) {
        return res.json({ disputes: [] });
      }
      filter.$or = orClauses;
    } else if (req.userCollege && role !== 'super_admin') {
      filter = { college_id: req.userCollege };
    } else if (role !== 'super_admin') {
      const tenant = await resolveAdminTenant(req);
      filter = tenant.collegeId ? { college_id: tenant.collegeId } : { _id: null };
    }

    if (req.query.status && req.query.status !== 'all') {
      filter.status = String(req.query.status);
    }

    const disputes = await AttendanceDispute.find(filter).sort({ created_at: -1 }).limit(100).lean();
    const emails = [...new Set(disputes.map((d) => String(d.student_email).toLowerCase()))];
    const students = emails.length
      ? await User.find({ email: { $in: emails } }, 'email full_name student_id roll_number usn').lean()
      : [];
    const stMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));

    const formatted = disputes.map((d) => {
      const st = stMap.get(String(d.student_email).toLowerCase());
      return {
        ...d,
        id: d._id.toString(),
        student_name: st?.full_name || d.student_email.split('@')[0],
        student_id: st?.student_id || st?.roll_number || st?.usn || null,
      };
    });
    res.json({ disputes: formatted });
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

// ─── POST /attendance/disputes/:id/resolve ────────────────────────
router.post('/disputes/:id/resolve', authenticate, requireRole(['teacher', 'hod', 'principal', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: 'Invalid dispute ID.' });
    }
    const { action, remarks, updated_status } = req.body || {};
    const normalizedAction = String(action || '').toLowerCase().trim();
    const ALLOWED_ACTIONS = ['approve', 'approved', 'reject', 'rejected', 'under_review', 'clarification', 'escalate', 'escalated', 'excused'];
    if (!ALLOWED_ACTIONS.includes(normalizedAction)) {
      return res.status(400).json({ detail: 'Action must be approve, reject, under_review, clarification, escalate, or excused.' });
    }

    const existing = await AttendanceDispute.findById(id);
    if (!existing) {
      return res.status(404).json({ detail: 'Dispute not found.' });
    }

    const role = (req.userRole || '').toLowerCase();
    const isAdmin = ['admin', 'super_admin', 'principal'].includes(role);
    if (isAdmin) {
      const tenant = await resolveAdminTenant(req);
      if (!isSameTenant(tenant, { college_id: existing.college_id })) {
        await auditLog(req.userEmail, req.userRole, 'PERMISSION_DENIED', { dispute_id: id, reason: 'cross_institution' }, req);
        return res.status(403).json({ detail: 'Forbidden: cross-institution dispute resolution denied.' });
      }
    } else {
      const ctx = await resolveTeacherContext(req.userEmail);
      if (existing.college_id && ctx?.teacher?.college_id && existing.college_id !== ctx.teacher.college_id) {
        await auditLog(req.userEmail, req.userRole, 'PERMISSION_DENIED', { dispute_id: id, reason: 'cross_institution' }, req);
        return res.status(403).json({ detail: 'Forbidden: cross-institution dispute resolution denied.' });
      }
      if (mongoose.Types.ObjectId.isValid(existing.session_id)) {
        const sess = await Session.findById(existing.session_id, 'teacher_id college_id').lean();
        if (sess && String(sess.teacher_id).toLowerCase() !== req.userEmail.toLowerCase() && role === 'teacher') {
          await auditLog(req.userEmail, req.userRole, 'PERMISSION_DENIED', { dispute_id: id, reason: 'not_session_owner' }, req);
          return res.status(403).json({ detail: 'Forbidden: you can only resolve disputes for your own classes.' });
        }
      }
    }

    const isApproved = normalizedAction.startsWith('approve') || normalizedAction === 'excused';
    const isRejected = normalizedAction.startsWith('reject');
    const isUnderReview = normalizedAction === 'under_review';
    const isClarification = normalizedAction === 'clarification';
    const isEscalated = normalizedAction.startsWith('escalat');

    const nextStatus = isApproved
      ? 'Approved'
      : isRejected
        ? 'Rejected'
        : isClarification
          ? 'Clarification'
          : isEscalated
            ? 'Escalated'
            : 'Under Review';

    const now = new Date();
    const cleanRemarks = remarks ? String(remarks).trim().slice(0, 1000) : '';
    const confirmFinalisedOverride = req.body?.confirm_finalised_override === true;

    let existingAtt = null;
    if (isApproved) {
      existingAtt = await Attendance.findOne({ student_email: existing.student_email, session_id: existing.session_id }).lean();
      if (existingAtt?.is_finalised && (!isAdmin || !confirmFinalisedOverride)) {
        return res.status(409).json({
          detail: 'Underlying attendance record is finalised. Admin finalised-override confirmation is required.',
        });
      }
    }

    // Atomic conditional update prevents duplicate final decisions
    const dispute = await AttendanceDispute.findOneAndUpdate(
      { _id: id, status: { $in: ['Pending', 'Under Review', 'Clarification', 'Escalated'] } },
      {
        $set: {
          status: nextStatus,
          resolved_by: req.userEmail,
          remarks: cleanRemarks,
          is_finalised_override: Boolean(isApproved && existingAtt?.is_finalised && confirmFinalisedOverride && isAdmin),
          updated_at: now,
          ...(isApproved || isRejected ? { resolved_at: now } : {}),
          ...(isEscalated ? { escalated_to: 'admin', escalated_at: now } : {}),
        },
        $push: {
          audit_trail: {
            status: nextStatus,
            actor: req.userEmail,
            role: req.userRole,
            note: cleanRemarks || `Marked as ${nextStatus}`,
            timestamp: now,
          },
        },
      },
      { new: true }
    );

    if (!dispute) {
      return res.status(409).json({ detail: `Dispute has already been finalized (${existing.status}).` });
    }

    if (isApproved) {
      const targetAttendanceStatus = normalizedAction === 'excused'
        ? 'Excused'
        : (['Present', 'Excused', 'Late'].includes(updated_status) ? updated_status : (dispute.requested_status || 'Present'));

      await Attendance.updateOne(
        {
          student_email: dispute.student_email,
          session_id: dispute.session_id,
          ...(confirmFinalisedOverride && isAdmin ? {} : { is_finalised: { $ne: true } }),
        },
        {
          $set: {
            status: targetAttendanceStatus,
            verified_by: 'manual',
            source: 'correction',
            marked_by: req.userEmail,
            previous_status: existingAtt?.status || dispute.original_status || 'Absent',
            reason: cleanRemarks || 'Approved via attendance correction request',
            subject: dispute.subject || undefined,
            college_id: dispute.college_id || req.userCollege || undefined,
            remarks: cleanRemarks || 'Approved via attendance correction request',
            is_voided: false,
            updated_at: now,
          },
          $inc: { version: 1 },
          $setOnInsert: { timestamp: dispute.session_date || now },
          $push: {
            edit_history: {
              previous_status: dispute.original_status || 'Absent',
              previous_status: existingAtt?.status || dispute.original_status || 'Absent',
              updated_status: targetAttendanceStatus,
              actor_email: req.userEmail,
              reason: cleanRemarks || 'Dispute approved',
              source: 'dispute',
              is_override: Boolean(existingAtt?.is_finalised && confirmFinalisedOverride && isAdmin),
              timestamp: now,
            },
          },
        },
        { upsert: true }
      );
      cache.invalidateAnalyticsForUser(dispute.student_email);
      trackJob(calculateHealthScore(dispute.student_email).catch(console.error));
    }

    trackJob(notificationService.createNotification(
      dispute.student_email,
      `Attendance Correction ${dispute.status}`,
      `Your attendance correction request for ${dispute.subject || dispute.session_id} was marked ${dispute.status.toLowerCase()}.`,
      'attendance',
      isApproved ? 'Info' : 'High',
      { dispute_id: dispute._id.toString(), session_id: dispute.session_id }
    ).catch(console.error));

    // Notify all active authorized guardians
    const { notifyAuthorizedGuardians } = require('../services/guardianService');
    trackJob((async () => {
      const studentUser = await User.findOne({ email: dispute.student_email }, 'full_name').lean();
      await notifyAuthorizedGuardians(dispute.student_email, {
        title: `Ward Correction ${dispute.status}`,
        message: `Attendance correction for ${studentUser?.full_name || 'your ward'} (${dispute.subject || 'Class'}) was marked ${dispute.status.toLowerCase()}.`,
        type: 'attendance',
        priority: 'Info',
        extraData: { dispute_id: dispute._id.toString() },
      });
    })().catch(() => { }));

    await auditLog(req.userEmail, req.userRole, 'DISPUTE_RESOLVED', { dispute_id: id, status: dispute.status, remarks: cleanRemarks }, req);
    res.json({ success: true, status: dispute.status, dispute });
  } catch (error) {
    reportInternalError(res, error, 'Attendance');
  }
});

module.exports = router;
