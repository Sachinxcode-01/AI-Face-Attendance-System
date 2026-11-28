'use strict';

const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../../../middleware/auth');

const teacherRoutes = require('../../../routes/teacher');
const sessionRoutes = require('../../../routes/sessions');
const leaveRoutes = require('../../../routes/leave');
const notificationRoutes = require('../../../routes/notifications');
const aiRoutes = require('../../../routes/ai');

router.use(authenticate, requireRole(['teacher', 'hod', 'principal', 'admin', 'super_admin']));

// Mount authoritative teacher routes at root of /api/v1/teacher
router.use('/', teacherRoutes);
router.use('/sessions', sessionRoutes);
router.use('/leave', leaveRoutes);
router.use('/notifications', notificationRoutes);
router.use('/nexa', aiRoutes);

module.exports = router;
