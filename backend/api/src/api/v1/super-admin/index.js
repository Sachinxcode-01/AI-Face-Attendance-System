'use strict';

const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../../../middleware/auth');

const superAdminRoutes = require('../../../routes/superAdmin');
const billingRoutes = require('../../../routes/billing');
const commercialAnalyticsRoutes = require('../../../routes/commercialAnalytics');
const customerSuccessRoutes = require('../../../routes/customerSuccess');
const tenderComplianceRoutes = require('../../../routes/tenderCompliance');
const whiteLabelRoutes = require('../../../routes/whiteLabel');
const sisRoutes = require('../../../routes/sis');
const aiRoutes = require('../../../routes/ai');

router.use(authenticate, requireRole(['super_admin']));

router.use('/', superAdminRoutes);
router.use('/', require('./saas.routes'));
router.use('/billing', billingRoutes);
router.use('/commercial', commercialAnalyticsRoutes);
router.use('/customer-success', customerSuccessRoutes);
router.use('/tender-compliance', tenderComplianceRoutes);
router.use('/white-label', whiteLabelRoutes);
router.use('/sis', sisRoutes);
router.use('/nexa', aiRoutes);

module.exports = router;
