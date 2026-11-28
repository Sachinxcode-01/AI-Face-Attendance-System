'use strict';

const express = require('express');
const router = express.Router();
const AttendanceDispute = require('../../../models/AttendanceDispute');
const attendanceRoutes = require('../../../routes/attendance');
const reportInternalError = require('../../../utils/httpError');

router.get('/', async (req, res) => {
  try {
    const disputes = await AttendanceDispute.find({ student_email: req.userEmail.toLowerCase() })
      .sort({ created_at: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: { disputes }, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Disputes');
  }
});

router.use('/', (req, res, next) => {
  req.url = `/disputes${req.url === '/' ? '' : req.url}`;
  attendanceRoutes(req, res, next);
});

module.exports = router;
