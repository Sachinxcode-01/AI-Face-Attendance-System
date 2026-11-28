'use strict';

const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../../../middleware/auth');

const managementRoutes = require('../../../routes/management');
const academicRoutes = require('../../../routes/academic');
const leaveRoutes = require('../../../routes/leave');
const securityRoutes = require('../../../routes/security');
const analyticsRoutes = require('../../../routes/analytics');
const reportRoutes = require('../../../routes/reports');
const notificationRoutes = require('../../../routes/notifications');
const aiRoutes = require('../../../routes/ai');

// Enforce institution-level administrative roles; super_admin is also permitted with tenant scope
router.use(authenticate, requireRole(['admin', 'hod', 'principal', 'management', 'super_admin']));

// Mount management + adminOperations routes at root of /api/v1/admin
router.use('/', managementRoutes);
router.use('/academic', academicRoutes);
router.use('/leave', leaveRoutes);
router.use('/security', securityRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/reports', reportRoutes);
router.use('/notifications', notificationRoutes);
router.use('/nexa', aiRoutes);

module.exports = router;
