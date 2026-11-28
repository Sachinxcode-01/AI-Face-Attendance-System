'use strict';

const express = require('express');
const router = express.Router();
const Notification = require('../../../models/Notification');
const Session = require('../../../models/Session');
const attendanceModule = require('../../../modules/attendance');
const reportInternalError = require('../../../utils/httpError');

router.get('/', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const [summary, unreadNotifications, activeSessions] = await Promise.all([
      attendanceModule.getStudentAttendanceSummary(email),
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

module.exports = router;
