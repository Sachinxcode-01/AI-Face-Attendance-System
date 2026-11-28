'use strict';

const express = require('express');
const router = express.Router();
const attendanceModule = require('../../../modules/attendance');
const attendanceRoutes = require('../../../routes/attendance');
const academicRoutes = require('../../../routes/academic');
const reportInternalError = require('../../../utils/httpError');

router.get('/', async (req, res) => {
  try {
    const summary = await attendanceModule.getStudentAttendanceSummary(req.userEmail.toLowerCase());
    if (!summary) return res.status(404).json({ detail: 'Student not found.' });
    res.json({ success: true, data: summary, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Attendance');
  }
});

router.get('/history', async (req, res) => {
  try {
    const history = await attendanceModule.getStudentAttendanceHistory(req.userEmail.toLowerCase(), req.query);
    if (!history) return res.status(404).json({ detail: 'Student not found.' });
    res.json({ success: true, data: history, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:AttendanceHistory');
  }
});

router.get('/subjects', async (req, res) => {
  try {
    const summary = await attendanceModule.getStudentAttendanceSummary(req.userEmail.toLowerCase());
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

router.get('/forecast', async (req, res) => {
  try {
    const target = req.query.target != null ? Number(req.query.target) : undefined;
    const summary = await attendanceModule.getStudentAttendanceSummary(req.userEmail.toLowerCase(), { targetPercentage: target });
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

router.post('/forecast/simulate', async (req, res) => {
  try {
    const result = await attendanceModule.simulateForecastForStudent(req.userEmail.toLowerCase(), {
      target: req.body?.target,
      attendUpcoming: req.body?.attend_upcoming,
      missUpcoming: req.body?.miss_upcoming,
      subject: typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : null,
    });
    if (!result) return res.status(404).json({ detail: 'Student not found.' });
    res.json({ success: true, data: result, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:ForecastSimulate');
  }
});

router.use('/calendar', (req, res, next) => { req.url = '/calendar'; academicRoutes(req, res, next); });
router.use('/analytics', (req, res, next) => { req.url = `/student/analytics/${encodeURIComponent(req.userEmail)}`; attendanceRoutes(req, res, next); });

module.exports = router;
