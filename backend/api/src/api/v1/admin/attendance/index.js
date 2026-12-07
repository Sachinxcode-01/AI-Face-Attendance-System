'use strict';

const express = require('express');
const router = express.Router();

const { authenticate, requireRole } = require('../../../../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../../../../shared/security/rbac');
const { resolveAdminTenant } = require('../../../../utils/tenantScope');
const reportInternalError = require('../../../../utils/httpError');
const cmd = require('../../../../modules/attendance/adminCommandCentre.service');
const { subscribeLiveStream } = require('../../../../modules/attendance/attendance.events');

const READ_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
router.use(authenticate, requireRole(READ_ROLES));

function actorCtx(req) {
  return { email: req.userEmail, role: req.userRole, ip: req.ip };
}

// ─── Command Centre Dashboard & Real-Time Live Stream ───────────────────
router.get('/dashboard', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.getCommandDashboard(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:Dashboard'); }
});

router.get('/live-monitor', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.getLiveMonitor(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:LiveMonitor'); }
});

router.get('/live-stream', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'connected', collegeId: tenant.collegeId || null, timestamp: new Date().toISOString() })}\n\n`);

    const unsub = subscribeLiveStream((evt) => {
      if (tenant.isSuperAdmin || !evt.collegeId || evt.collegeId === tenant.collegeId) {
        res.write(`data: ${JSON.stringify(evt)}\n\n`);
      }
    });
    const ping = setInterval(() => {
      res.write(`data: ${JSON.stringify({ type: 'heartbeat', timestamp: new Date().toISOString() })}\n\n`);
    }, 25000);
    if (ping.unref) ping.unref();

    req.on('close', () => {
      clearInterval(ping);
      unsub();
    });
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:LiveStream'); }
});

// ─── Sessions Governance & Eligible Rosters ─────────────────────────────
router.get('/sessions', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.listSessionsAdmin(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ListSessions'); }
});

router.post('/sessions', requirePermission(PERMISSIONS.SESSIONS_ADMIN_CREATE), async (req, res) => {
  try {
    const out = await cmd.createAdminSession(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:CreateSession'); }
});

router.post('/sessions/:id/intervene', requirePermission(PERMISSIONS.SESSIONS_ADMIN_INTERVENE), async (req, res) => {
  try {
    const out = await cmd.interveneSession(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:InterveneSession'); }
});

router.get('/sessions/:id/eligible-roster', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.getSessionEligibleRoster(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:EligibleRoster'); }
});

// ─── Explorer, Export, Drafts, Impact Preview, Manual & Bulk Marking ────
router.get('/records', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.queryAttendanceExplorer(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:Records'); }
});

router.get('/records/export', requirePermission(PERMISSIONS.ATTENDANCE_EXPORT), async (req, res) => {
  try {
    const out = await cmd.exportAttendanceExplorer(await resolveAdminTenant(req), req.query, actorCtx(req));
    if (out.isDownload) {
      res.setHeader('Content-disposition', `attachment; filename=${out.filename}`);
      res.set('Content-Type', out.mime);
      return res.send(out.content);
    }
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ExportRecords'); }
});

router.get('/drafts/:sessionId', requirePermission(PERMISSIONS.ATTENDANCE_MANUAL_RECORD), async (req, res) => {
  try {
    const out = await cmd.getManualDraft(await resolveAdminTenant(req), req.params.sessionId);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:GetDraft'); }
});

router.post('/drafts', requirePermission(PERMISSIONS.ATTENDANCE_MANUAL_RECORD), async (req, res) => {
  try {
    const out = await cmd.saveManualDraft(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:SaveDraft'); }
});

router.post('/preview-impact', requirePermission(PERMISSIONS.ATTENDANCE_MANUAL_RECORD), async (req, res) => {
  try {
    const out = await cmd.previewManualOrBulkImpact(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:PreviewImpact'); }
});

router.post('/manual', requirePermission(PERMISSIONS.ATTENDANCE_MANUAL_RECORD), async (req, res) => {
  try {
    const out = await cmd.recordManualOrBulkAttendance(await resolveAdminTenant(req), req.body || {}, actorCtx(req), { source: 'manual' });
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ManualRecord'); }
});

router.post('/bulk', requirePermission(PERMISSIONS.ATTENDANCE_BULK_RECORD), async (req, res) => {
  try {
    const out = await cmd.recordManualOrBulkAttendance(await resolveAdminTenant(req), req.body || {}, actorCtx(req), { source: 'bulk' });
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:BulkRecord'); }
});

router.post('/records/:id/correct', requirePermission(PERMISSIONS.ATTENDANCE_CORRECT_RECORDS), async (req, res) => {
  try {
    const out = await cmd.correctOrVoidRecord(await resolveAdminTenant(req), req.params.id, { ...(req.body || {}), action: 'correct' }, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:CorrectRecord'); }
});

router.post('/records/:id/void', requirePermission(PERMISSIONS.ATTENDANCE_CORRECT_RECORDS), async (req, res) => {
  try {
    const out = await cmd.correctOrVoidRecord(await resolveAdminTenant(req), req.params.id, { ...(req.body || {}), action: 'void' }, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:VoidRecord'); }
});

// ─── Shortage, Breakdown & Historical Reporting ─────────────────────────
router.get('/shortages', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.getShortageAndAnalyticsReport(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:Shortages'); }
});

router.get('/historical', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.getHistoricalAttendanceReport(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:Historical'); }
});

// ─── CSV Import Dry-Run & Commit ────────────────────────────────────────
router.post('/import/preview', requirePermission(PERMISSIONS.ATTENDANCE_IMPORT), async (req, res) => {
  try {
    const out = await cmd.previewCsvImport(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ImportPreview'); }
});

router.post('/import/commit', requirePermission(PERMISSIONS.ATTENDANCE_IMPORT), async (req, res) => {
  try {
    const out = await cmd.commitCsvImport(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ImportCommit'); }
});

// ─── Anomalies, Reconciliation & Finalisation Locks ─────────────────────
router.post('/anomalies/scan', requirePermission(PERMISSIONS.ATTENDANCE_ANOMALIES_MANAGE), async (req, res) => {
  try {
    const out = await cmd.scanAttendanceAnomalies(await resolveAdminTenant(req), actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ScanAnomalies'); }
});

router.get('/anomalies', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.listAnomalies(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ListAnomalies'); }
});

router.post('/anomalies/:id/resolve', requirePermission(PERMISSIONS.ATTENDANCE_ANOMALIES_MANAGE), async (req, res) => {
  try {
    const out = await cmd.resolveAnomaly(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ResolveAnomaly'); }
});

router.post('/reconciliation/scan', requirePermission(PERMISSIONS.ATTENDANCE_RECONCILE), async (req, res) => {
  try {
    const out = await cmd.scanReconciliations(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ScanReconciliations'); }
});

router.get('/reconciliation', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.listReconciliations(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ListReconciliations'); }
});

router.post('/reconciliation/:id/resolve', requirePermission(PERMISSIONS.ATTENDANCE_RECONCILE), async (req, res) => {
  try {
    const out = await cmd.resolveReconciliation(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ResolveReconciliation'); }
});

router.post('/finalise', requirePermission(PERMISSIONS.ATTENDANCE_FINALISE), async (req, res) => {
  try {
    const out = await cmd.finaliseAttendanceScope(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:FinaliseScope'); }
});

router.get('/locks', requirePermission(PERMISSIONS.ATTENDANCE_COMMAND_READ), async (req, res) => {
  try {
    const out = await cmd.listFinalisationLocks(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ListLocks'); }
});

router.post('/locks/:id/reopen', requirePermission(PERMISSIONS.ATTENDANCE_REOPEN_FINALISED), async (req, res) => {
  try {
    const out = await cmd.reopenFinalisedLock(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'AttendanceCmd:ReopenLock'); }
});

module.exports = router;
