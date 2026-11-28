'use strict';

const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../../../middleware/auth');

const teacherRoutes = require('../../../routes/teacher');
const notificationRoutes = require('../../../routes/notifications');
const aiRoutes = require('../../../routes/ai');

router.use(authenticate, requireRole(['teacher', 'hod', 'principal', 'admin', 'super_admin']));

router.use('/', teacherRoutes);
router.use('/sessions', require('./sessions.routes'));
router.use('/leave', require('./leave.routes'));
router.use('/notifications', notificationRoutes);
router.use('/nexa', aiRoutes);

module.exports = router;
