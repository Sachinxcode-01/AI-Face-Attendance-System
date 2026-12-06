const express = require('express');
const router = express.Router();
const SisService = require('../services/sisService');
const College = require('../models/College');
const { authenticate, requireRole } = require('../middleware/auth');
const { requireEntitlement } = require('../modules/entitlements/entitlements.service');
const { resolveAdminTenant } = require('../utils/tenantScope');
const auditService = require('../services/auditService');
const reportInternalError = require('../utils/httpError');

function validateSafeSisUrl(rawUrl) {
  if (!rawUrl) return { ok: true, url: null };
  try {
    const parsed = new URL(String(rawUrl).trim());
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      return { ok: false, reason: 'SIS API URL must use http or https.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return { ok: false, reason: 'SIS API URL cannot target internal or loopback addresses.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, reason: 'Invalid SIS API URL format.' };
  }
}

// ─── GET /sis/connectors ──────────────────────────────────────────────
router.get('/connectors', authenticate, requireRole(['super_admin', 'admin', 'principal']), (req, res) => {
  try {
    const connectors = SisService.getSupportedConnectors();
    res.json({ success: true, count: connectors.length, connectors });
  } catch (err) {
    reportInternalError(res, err, 'SIS:GetConnectors');
  }
});

// ─── POST /sis/test-connection ────────────────────────────────────────
router.post('/test-connection', authenticate, requireRole(['super_admin', 'admin']), requireEntitlement('sis_sync'), async (req, res) => {
  try {
    const { provider, apiUrl, apiKey } = req.body;
    const urlCheck = validateSafeSisUrl(apiUrl);
    if (!urlCheck.ok) {
      return res.status(400).json({ success: false, detail: urlCheck.reason });
    }
    const result = await SisService.testConnection({ provider, apiUrl: urlCheck.url, apiKey });
    res.json({ success: result.success, details: result });
  } catch (err) {
    reportInternalError(res, err, 'SIS:TestConnection');
  }
});

// ─── POST /sis/configure ──────────────────────────────────────────────
router.post('/configure', authenticate, requireRole(['super_admin', 'admin']), requireEntitlement('sis_sync'), async (req, res) => {
  try {
    const { collegeCode, provider, apiUrl, autoSyncFrequencyHours, syncEnabled } = req.body;
    const tenant = await resolveAdminTenant(req);
    const requestedCode = collegeCode ? String(collegeCode).trim().toUpperCase() : null;

    if (!tenant.isSuperAdmin) {
      if (!tenant.collegeCode) {
        return res.status(400).json({ success: false, detail: 'Institution record required.' });
      }
      if (requestedCode && requestedCode !== tenant.collegeCode.toUpperCase()) {
        return res.status(403).json({ success: false, detail: 'Forbidden: Cross-institution SIS configuration denied.' });
      }
    }

    const effectiveCode = tenant.isSuperAdmin ? (requestedCode || tenant.collegeCode) : tenant.collegeCode;
    if (!effectiveCode) {
      return res.status(400).json({ success: false, detail: 'collegeCode is required' });
    }

    const urlCheck = validateSafeSisUrl(apiUrl);
    if (!urlCheck.ok) {
      return res.status(400).json({ success: false, detail: urlCheck.reason });
    }

    const updated = await College.findOneAndUpdate(
      { code: effectiveCode.toUpperCase() },
      {
        $set: {
          'sis_config.provider': provider || 'none',
          'sis_config.api_url': urlCheck.url,
          'sis_config.sync_enabled': syncEnabled !== undefined ? Boolean(syncEnabled) : true,
          'sis_config.auto_sync_frequency_hours': Math.max(1, Math.min(168, Number(autoSyncFrequencyHours) || 24))
        }
      },
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ success: false, detail: 'College not found' });
    }

    await auditService.log('SIS_CONFIGURED', req.userEmail, req.userRole, {
      provider: updated.sis_config.provider,
      sync_enabled: updated.sis_config.sync_enabled,
      college_id: updated._id.toString(),
    }, req.ip, { module: 'ADMIN', entityId: updated._id.toString(), collegeId: updated._id.toString() });

    res.json({
      success: true,
      message: 'SIS configuration saved successfully',
      sis_config: updated.sis_config
    });
  } catch (err) {
    reportInternalError(res, err, 'SIS:Configure');
  }
});

// ─── POST /sis/sync ───────────────────────────────────────────────────
router.post('/sync', authenticate, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { collegeCode, provider, forceFullSync } = req.body;
    const tenant = await resolveAdminTenant(req);
    const requestedCode = collegeCode ? String(collegeCode).trim().toUpperCase() : null;

    if (!tenant.isSuperAdmin && requestedCode && tenant.collegeCode && requestedCode !== tenant.collegeCode.toUpperCase()) {
      return res.status(403).json({ success: false, detail: 'Forbidden: Cross-institution SIS sync denied.' });
    }

    const targetCode = tenant.isSuperAdmin ? (requestedCode || tenant.collegeCode || req.user?.college) : (tenant.collegeCode || req.user?.college);
    if (!targetCode) {
      return res.status(400).json({ success: false, detail: 'College code is required' });
    }

    const summary = await SisService.syncRoster(targetCode, { provider, forceFullSync });
    await auditService.log('SIS_SYNC_EXECUTED', req.userEmail, req.userRole, {
      target_code: targetCode,
      provider: provider || 'configured',
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ADMIN', collegeId: tenant.collegeId });

    res.json({ success: true, message: 'SIS roster synchronization completed', summary });
  } catch (err) {
    reportInternalError(res, err, 'SIS:Sync');
  }
});

// ─── POST /sis/oneroster/validate-csv ──────────────────────────────────
router.post('/oneroster/validate-csv', authenticate, requireRole(['super_admin', 'admin']), (req, res) => {
  try {
    const { csvData } = req.body;
    if (!csvData) {
      return res.status(400).json({ success: false, detail: 'csvData string payload is required' });
    }
    const result = SisService.parseOneRosterCsv(csvData);
    res.json({ success: true, validation: result });
  } catch (err) {
    res.status(400).json({ success: false, detail: err.message });
  }
});

module.exports = router;
