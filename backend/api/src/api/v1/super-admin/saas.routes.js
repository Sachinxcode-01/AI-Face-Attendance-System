'use strict';

const express = require('express');
const router = express.Router();
const College = require('../../../models/College');
const tenantLifecycle = require('../../../modules/institutions/tenantLifecycle.service');
const entitlementsService = require('../../../modules/entitlements/entitlements.service');
const featureFlagsService = require('../../../modules/feature-flags/featureFlags.service');
const reportInternalError = require('../../../utils/httpError');

// ─── Tenant Lifecycle Routes ────────────────────────────────────────
router.post('/institutions/provision', async (req, res) => {
  try {
    const result = await tenantLifecycle.provisionInstitution(req.body || {}, req.userEmail);
    res.status(result.created ? 201 : 200).json({ success: true, ...result });
  } catch (err) {
    if (err.isOperational) return res.status(err.status).json({ success: false, detail: err.message });
    reportInternalError(res, err, 'SuperAdmin:ProvisionInstitution');
  }
});

router.post('/institutions/:code/suspend', async (req, res) => {
  try {
    const college = await tenantLifecycle.setLifecycleStatus(req.params.code, 'suspended', req.body?.reason, req.userEmail);
    res.json({ success: true, college });
  } catch (err) {
    if (err.isOperational) return res.status(err.status).json({ success: false, detail: err.message });
    reportInternalError(res, err, 'SuperAdmin:SuspendInstitution');
  }
});

router.post('/institutions/:code/reactivate', async (req, res) => {
  try {
    const college = await tenantLifecycle.setLifecycleStatus(req.params.code, 'active', req.body?.reason, req.userEmail);
    res.json({ success: true, college });
  } catch (err) {
    if (err.isOperational) return res.status(err.status).json({ success: false, detail: err.message });
    reportInternalError(res, err, 'SuperAdmin:ReactivateInstitution');
  }
});

router.post('/institutions/:code/offboard', async (req, res) => {
  try {
    const college = await tenantLifecycle.setLifecycleStatus(req.params.code, 'offboarded', req.body?.reason, req.userEmail);
    res.json({ success: true, college });
  } catch (err) {
    if (err.isOperational) return res.status(err.status).json({ success: false, detail: err.message });
    reportInternalError(res, err, 'SuperAdmin:OffboardInstitution');
  }
});

router.get('/institutions/:code/export', async (req, res) => {
  try {
    const data = await tenantLifecycle.exportInstitutionData(req.params.code, req.userEmail);
    res.json({ success: true, data });
  } catch (err) {
    if (err.isOperational) return res.status(err.status).json({ success: false, detail: err.message });
    reportInternalError(res, err, 'SuperAdmin:ExportInstitution');
  }
});

// ─── Entitlements Routes ────────────────────────────────────────────
router.get('/entitlements/:code', async (req, res) => {
  try {
    const result = await entitlementsService.getCollegeEntitlements(req.params.code);
    res.json({ success: true, ...result });
  } catch (err) {
    if (err.isOperational) return res.status(err.status).json({ success: false, detail: err.message });
    reportInternalError(res, err, 'SuperAdmin:GetEntitlements');
  }
});

router.patch('/entitlements/:code', async (req, res) => {
  try {
    const cleanCode = String(req.params.code).toUpperCase();
    const overrides = req.body?.overrides && typeof req.body.overrides === 'object' ? req.body.overrides : {};
    const college = await College.findOneAndUpdate(
      { code: cleanCode },
      { $set: { entitlement_overrides: overrides } },
      { returnDocument: 'after' }
    ).lean();
    if (!college) return res.status(404).json({ success: false, detail: 'Institution not found.' });
    res.json({ success: true, entitlements: entitlementsService.resolveEntitlements(college) });
  } catch (err) {
    reportInternalError(res, err, 'SuperAdmin:UpdateEntitlements');
  }
});

// ─── Feature Flags Routes ───────────────────────────────────────────
router.get('/feature-flags', async (req, res) => {
  try {
    const flags = await featureFlagsService.listFlags();
    res.json({ success: true, flags });
  } catch (err) {
    reportInternalError(res, err, 'SuperAdmin:ListFlags');
  }
});

router.put('/feature-flags', async (req, res) => {
  try {
    if (!req.body?.key) return res.status(400).json({ success: false, detail: 'Feature flag key is required.' });
    const flag = await featureFlagsService.upsertFlag(req.body, req.userEmail);
    res.json({ success: true, flag });
  } catch (err) {
    reportInternalError(res, err, 'SuperAdmin:UpsertFlag');
  }
});

module.exports = router;
