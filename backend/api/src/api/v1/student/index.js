'use strict';

const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../../../middleware/auth');

const attendanceRoutes = require('../../../routes/attendance');
const academicRoutes = require('../../../routes/academic');
const notificationRoutes = require('../../../routes/notifications');
const reportRoutes = require('../../../routes/reports');
const aiRoutes = require('../../../routes/ai');

// Enforce authenticated student access across the entire /api/v1/student surface
router.use(authenticate, requireRole(['student']));

    router.use('/dashboard', require('./dashboard.routes'));
    router.use('/', require('./profile.routes'));
    router.use('/attendance', require('./attendance.routes'));
    router.use('/disputes', require('./disputes.routes'));
    router.use('/leave', require('./leave.routes'));

router.use('/checkin', (req, res, next) => { req.url = '/mark'; attendanceRoutes(req, res, next); });
router.use('/timetable', (req, res, next) => { req.url = '/timetable'; academicRoutes(req, res, next); });
router.use('/announcements', (req, res, next) => { req.url = '/announcements'; academicRoutes(req, res, next); });
router.use('/notifications', notificationRoutes);
router.use('/reports', (req, res, next) => {
  req.url = `/student/${encodeURIComponent(req.userEmail)}${req.url === '/' ? '' : req.url}`;
  reportRoutes(req, res, next);
});
router.use('/nexa', aiRoutes);

module.exports = router;
