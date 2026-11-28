'use strict';

const express = require('express');
const router = express.Router();
const User = require('../../../models/User');
const Notification = require('../../../models/Notification');
const AttendanceDispute = require('../../../models/AttendanceDispute');
const Leave = require('../../../models/Leave');
const Session = require('../../../models/Session');
const { authenticate, requireRole } = require('../../../middleware/auth');
const reportInternalError = require('../../../utils/httpError');
const {
  getStudentAttendanceSummary,
  getStudentAttendanceHistory,
} = require('../../../services/studentAttendanceService');
const { simulateScenario } = require('../../../services/attendanceCalculator');
const attendanceRoutes = require('../../../routes/attendance');
const academicRoutes = require('../../../routes/academic');
const leaveRoutes = require('../../../routes/leave');
const notificationRoutes = require('../../../routes/notifications');
const reportRoutes = require('../../../routes/reports');
const aiRoutes = require('../../../routes/ai');

// Enforce authenticated student access across the entire /api/v1/student surface
router.use(authenticate, requireRole(['student']));

// GET /api/v1/student/dashboard
router.get('/dashboard', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const [summary, unreadNotifications, activeSessions] = await Promise.all([
      getStudentAttendanceSummary(email),
      Notification.countDocuments({ user_id: email, is_read: { $ne: true } }),
      Session.find({
        is_active: true,
        ...(req.userCollegeId ? { college_id: req.userCollegeId } : {}),
      })
        .sort({ start_time: -1 })
        .limit(5)
        .select('subject subject_code teacher_id room start_time expires_at status verification_methods')
        .lean(),
    ]);

    if (!summary) {
      return res.status(404).json({ detail: 'Student profile not found.' });
    }

    res.json({
      success: true,
      data: {
        ...summary,
        unread_notifications: unreadNotifications,
        active_sessions: activeSessions.map((s) => ({ ...s, id: s._id.toString(), _id: undefined })),
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Dashboard');
  }
});

// GET /api/v1/student/profile
router.get('/profile', async (req, res) => {
  try {
    const user = await User.findOne(
      { email: req.userEmail.toLowerCase() },
      'email full_name role usn student_id roll_number department semester course section college college_id phone dob gender address profilePhotoUrl avatar_url email_verified mfa_enabled biometric_registered setup_completed language_preference theme_preference notification_preferences'
    ).lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });
    res.json({ success: true, data: user, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Profile');
  }
});

// GET /api/v1/student/digital-id
router.get('/digital-id', async (req, res) => {
  try {
    const user = await User.findOne(
      { email: req.userEmail.toLowerCase() },
      'email full_name usn student_id roll_number department semester course section college college_id profilePhotoUrl avatar_url biometric_registered account_status'
    ).lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });
    res.json({
      success: true,
      data: {
        id: user._id.toString(),
        full_name: user.full_name,
        email: user.email,
        usn: user.usn || user.student_id || null,
        roll_number: user.roll_number || null,
        department: user.department || null,
        semester: user.semester || null,
        course: user.course || null,
        section: user.section || null,
        college: user.college || null,
        college_id: user.college_id || null,
        avatar_url: user.profilePhotoUrl || user.avatar_url || null,
        biometric_registered: Boolean(user.biometric_registered),
        status: user.account_status || 'active',
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:DigitalId');
  }
});

// GET /api/v1/student/attendance
router.get('/attendance', async (req, res) => {
  try {
    const summary = await getStudentAttendanceSummary(req.userEmail.toLowerCase());
    if (!summary) return res.status(404).json({ detail: 'Student not found.' });
    res.json({ success: true, data: summary, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Attendance');
  }
});

// GET /api/v1/student/attendance/history
router.get('/attendance/history', async (req, res) => {
  try {
    const history = await getStudentAttendanceHistory(req.userEmail.toLowerCase(), req.query);
    if (!history) return res.status(404).json({ detail: 'Student not found.' });
    res.json({ success: true, data: history, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:AttendanceHistory');
  }
});

// GET /api/v1/student/attendance/subjects
router.get('/attendance/subjects', async (req, res) => {
  try {
    const summary = await getStudentAttendanceSummary(req.userEmail.toLowerCase());
    if (!summary) return res.status(404).json({ detail: 'Student not found.' });
    res.json({
      success: true,
      data: { subjects: summary.subjects || [], policy: summary.policy },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:AttendanceSubjects');
  }
});

// GET /api/v1/student/attendance/forecast & POST /api/v1/student/attendance/forecast/simulate
router.get('/attendance/forecast', async (req, res) => {
  try {
    const target = req.query.target != null ? Number(req.query.target) : undefined;
    const summary = await getStudentAttendanceSummary(req.userEmail.toLowerCase(), { targetPercentage: target });
    if (!summary) return res.status(404).json({ detail: 'Student not found.' });
    res.json({
      success: true,
      data: { forecast: summary.forecast, risk: summary.risk, policy: summary.policy },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Forecast');
  }
});

router.post('/attendance/forecast/simulate', async (req, res) => {
  try {
    const summary = await getStudentAttendanceSummary(req.userEmail.toLowerCase());
    if (!summary) return res.status(404).json({ detail: 'Student not found.' });
    const target = req.body?.target != null ? Number(req.body.target) : summary.policy.minPercentage;
    const attendUpcoming = Math.max(0, Math.min(500, parseInt(req.body?.attend_upcoming ?? '0', 10) || 0));
    const missUpcoming = Math.max(0, Math.min(500, parseInt(req.body?.miss_upcoming ?? '0', 10) || 0));
    const subjectName = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : null;

    let baseAttended = summary.total_present;
    let baseConducted = summary.total_conducted;
    if (subjectName && subjectName !== 'all') {
      const sub = summary.subjects.find((s) => s.subject.toLowerCase() === subjectName.toLowerCase());
      baseAttended = sub ? sub.attended : 0;
      baseConducted = sub ? sub.conducted : 0;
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
      data: { scope: subjectName || 'overall', current: { attended: baseAttended, conducted: baseConducted }, simulation },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:ForecastSimulate');
  }
});

// Delegate shared student-authorised sub-surfaces to authoritative routers
router.use('/attendance/calendar', (req, res, next) => { req.url = '/calendar'; academicRoutes(req, res, next); });
router.use('/attendance/analytics', (req, res, next) => { req.url = `/student/analytics/${encodeURIComponent(req.userEmail)}`; attendanceRoutes(req, res, next); });
router.use('/checkin', (req, res, next) => { req.url = '/mark'; attendanceRoutes(req, res, next); });
router.use('/timetable', (req, res, next) => { req.url = '/timetable'; academicRoutes(req, res, next); });
router.use('/announcements', (req, res, next) => { req.url = '/announcements'; academicRoutes(req, res, next); });
router.use('/leave', leaveRoutes);
router.use('/disputes', (req, res, next) => {
  if (req.method === 'GET') {
    AttendanceDispute.find({ student_email: req.userEmail.toLowerCase() })
      .sort({ created_at: -1 })
      .limit(100)
      .lean()
      .then((disputes) => res.json({ success: true, data: { disputes }, meta: { requestId: req.requestId || null } }))
      .catch((err) => reportInternalError(res, err, 'StudentV1:Disputes'));
    return;
  }
  req.url = `/disputes${req.url === '/' ? '' : req.url}`;
  attendanceRoutes(req, res, next);
});
router.use('/notifications', notificationRoutes);
router.use('/reports', (req, res, next) => {
  req.url = `/student/${encodeURIComponent(req.userEmail)}${req.url === '/' ? '' : req.url}`;
  reportRoutes(req, res, next);
});
router.use('/nexa', aiRoutes);

// GET /api/v1/student/leave-summary
router.get('/leave/summary', async (req, res) => {
  try {
    const leaves = await Leave.find({ student_email: req.userEmail.toLowerCase() }).sort({ created_at: -1 }).limit(50).lean();
    res.json({ success: true, data: { leaves }, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:LeaveSummary');
  }
});

module.exports = router;
