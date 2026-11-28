'use strict';

const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../../../middleware/auth');

const academicRoutes = require('../../../routes/academic');
const leaveRoutes = require('../../../routes/leave');
const securityRoutes = require('../../../routes/security');
const analyticsRoutes = require('../../../routes/analytics');
const reportRoutes = require('../../../routes/reports');
const notificationRoutes = require('../../../routes/notifications');
const aiRoutes = require('../../../routes/ai');

router.use(authenticate, requireRole(['admin', 'hod', 'principal', 'management', 'super_admin']));

router.use('/', require('./management.routes'));
router.use('/academic', academicRoutes);
router.use('/leave', leaveRoutes);
router.use('/security', securityRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/reports', reportRoutes);
router.use('/notifications', notificationRoutes);
router.use('/nexa', aiRoutes);

module.exports = router;
