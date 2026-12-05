'use strict';

const express = require('express');
const router = express.Router();

// ─── Role-Based API v1 Surfaces ─────────────────────────────────────
router.use('/auth', require('./auth'));
router.use('/student', require('./student'));
router.use('/teacher', require('./teacher'));
router.use('/admin', require('./admin'));
router.use('/parent', require('./parent'));
router.use('/super-admin', require('./super-admin'));
router.use('/', require('./shared'));

// ─── Shared Domain & Legacy-Compatible v1 Mounts ────────────────────
router.use('/attendance', require('../../routes/attendance'));
router.use('/attendance/accuracy', require('../../routes/accuracy'));
router.use('/accuracy', require('../../routes/accuracy'));
router.use('/leave', require('../../routes/leave'));
router.use('/analytics', require('../../routes/analytics'));
router.use('/notifications', require('../../routes/notifications'));
router.use('/sessions', require('../../routes/sessions'));
router.use('/academic', require('../../routes/academic'));
router.use('/reports', require('../../routes/reports'));
router.use('/security', require('../../routes/security'));
router.use('/telemetry', require('../../routes/telemetry'));
router.use('/management', require('../../routes/management'));
router.use('/colleges', require('../../routes/colleges'));
router.use('/demo', require('../../routes/demo'));
router.use('/pilot', require('../../routes/demo'));
router.use('/sis', require('../../routes/sis'));
router.use('/white-label', require('../../routes/whiteLabel'));
router.use('/billing', require('../../routes/billing'));
router.use('/customer-success', require('../../routes/customerSuccess'));
router.use('/demo-env', require('../../routes/demoEnvironment'));
router.use('/commercial', require('../../routes/commercialAnalytics'));
router.use('/tender-compliance', require('../../routes/tenderCompliance'));
router.use('/', require('../../routes/apiCompat'));
router.use('/', require('../../routes/ai'));

module.exports = router;
