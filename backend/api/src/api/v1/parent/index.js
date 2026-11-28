'use strict';

const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../../../middleware/auth');

const parentRoutes = require('../../../routes/parent');
const notificationRoutes = require('../../../routes/notifications');
const aiRoutes = require('../../../routes/ai');

router.use(authenticate, requireRole(['parent', 'admin', 'super_admin']));

// Mount authoritative relationship-verified parent routes
router.use('/', parentRoutes);
router.use('/notifications', notificationRoutes);
router.use('/nexa', aiRoutes);

module.exports = router;
