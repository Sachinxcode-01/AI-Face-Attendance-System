'use strict';

const express = require('express');
const router = express.Router();

const { authenticate, requireRole } = require('../../../../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../../../../shared/security/rbac');
const { resolveAdminTenant } = require('../../../../utils/tenantScope');
const reportInternalError = require('../../../../utils/httpError');
const gov = require('../../../../modules/attendance/policyLeaveDispute.service');

const READ_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
router.use(authenticate, requireRole(READ_ROLES));

function actorCtx(req) {
  return { email: req.userEmail, role: req.userRole, ip: req.ip };
}

// ─── Scoped Attendance Policy Overrides & Version Rollback ───────────────
router.get('/policy/rules', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await gov.listPolicyRules(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:ListPolicyRules'); }
});

router.post('/policy/rules', requirePermission(PERMISSIONS.POLICY_MANAGE), async (req, res) => {
  try {
    const out = await gov.upsertPolicyRule(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:UpsertPolicyRule'); }
});

router.delete('/policy/rules/:id', requirePermission(PERMISSIONS.POLICY_MANAGE), async (req, res) => {
  try {
    const out = await gov.archivePolicyRule(await resolveAdminTenant(req), req.params.id, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:ArchivePolicyRule'); }
});

router.post('/policy/rollback/:version', requirePermission(PERMISSIONS.POLICY_ROLLBACK), async (req, res) => {
  try {
    const out = await gov.rollbackPolicyVersion(await resolveAdminTenant(req), req.params.version, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:RollbackPolicy'); }
});

// ─── Admin Leave Governance, Bulk Action & Attendance Sync ───────────────
router.get('/leaves', requirePermission(PERMISSIONS.LEAVE_READ_ALL), async (req, res) => {
  try {
    const out = await gov.queryAdminLeaves(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:ListLeaves'); }
});

router.post('/leaves/bulk', requirePermission(PERMISSIONS.LEAVE_BULK_ACTION), async (req, res) => {
  try {
    const out = await gov.bulkLeaveAction(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:BulkLeaves'); }
});

router.get('/leaves/:id/sync-preview', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await gov.previewOrSyncLeaveToAttendance(await resolveAdminTenant(req), req.params.id, { commit: false }, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:LeaveSyncPreview'); }
});

router.post('/leaves/:id/sync-attendance', requirePermission(PERMISSIONS.ATTENDANCE_CORRECT_RECORDS), async (req, res) => {
  try {
    const out = await gov.previewOrSyncLeaveToAttendance(await resolveAdminTenant(req), req.params.id, { commit: true, reason: req.body?.reason }, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:LeaveSyncCommit'); }
});

// ─── Dispute SLA Governance & Bulk Resolution ────────────────────────────
router.get('/disputes', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await gov.queryAdminDisputes(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:ListDisputes'); }
});

router.post('/disputes/sla-scan', requirePermission(PERMISSIONS.DISPUTE_SLA_MANAGE), async (req, res) => {
  try {
    const out = await gov.scanAndEscalateDisputeSla(await resolveAdminTenant(req), actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:ScanDisputeSla'); }
});

router.post('/disputes/bulk', requirePermission(PERMISSIONS.DISPUTE_BULK_RESOLVE), async (req, res) => {
  try {
    const out = await gov.bulkResolveDisputes(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttGov:BulkDisputes'); }
});

module.exports = router;
