'use strict';

const express = require('express');
const router = express.Router();

const { authenticate, requireRole } = require('../../../../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../../../../shared/security/rbac');
const { resolveAdminTenant } = require('../../../../utils/tenantScope');
const reportInternalError = require('../../../../utils/httpError');
const ttModule = require('../../../../modules/timetable');

const READ_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
router.use(authenticate, requireRole(READ_ROLES));

function actorCtx(req) {
  return { email: req.userEmail, role: req.userRole, ip: req.ip };
}

// ─── Dashboard, Unified Views & Analytics ───────────────────────────────
router.get('/dashboard', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.getTimetableDashboard(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:Dashboard'); }
});

router.get('/view', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.getUnifiedScheduleView(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:View'); }
});

router.get('/analytics', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.getTimetableAnalytics(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:Analytics'); }
});

// ─── Resources & Conflict Resolution ────────────────────────────────────
router.get('/resources/available', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.findAvailableResources(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:AvailableResources'); }
});

router.get('/classrooms/:room/impact', requirePermission(PERMISSIONS.TIMETABLE_CONFLICTS_REVIEW), async (req, res) => {
  try {
    const out = await ttModule.getClassroomUnavailableImpact(await resolveAdminTenant(req), req.params.room);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:RoomImpact'); }
});

router.get('/conflicts', requirePermission(PERMISSIONS.TIMETABLE_CONFLICTS_REVIEW), async (req, res) => {
  try {
    const out = await ttModule.detectVersionConflicts(await resolveAdminTenant(req), req.query.version_id || null, req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:Conflicts'); }
});

// ─── Configurable Time Slots ────────────────────────────────────────────
router.get('/slots', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.listTimeSlots(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:ListSlots'); }
});

router.post('/slots', requirePermission(PERMISSIONS.TIMETABLE_CONSTRAINTS_MANAGE), async (req, res) => {
  try {
    const out = await ttModule.createTimeSlot(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:CreateSlot'); }
});

router.patch('/slots/:id', requirePermission(PERMISSIONS.TIMETABLE_CONSTRAINTS_MANAGE), async (req, res) => {
  try {
    const out = await ttModule.updateTimeSlot(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:UpdateSlot'); }
});

router.post('/slots/:id/:action', requirePermission(PERMISSIONS.TIMETABLE_CONSTRAINTS_MANAGE), async (req, res) => {
  try {
    const out = await ttModule.transitionTimeSlot(await resolveAdminTenant(req), req.params.id, req.params.action, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:TransitionSlot'); }
});

router.delete('/slots/:id', requirePermission(PERMISSIONS.TIMETABLE_ARCHIVE), async (req, res) => {
  try {
    const out = await ttModule.deleteTimeSlot(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:DeleteSlot'); }
});

// ─── Hard & Soft Constraint Profiles ────────────────────────────────────
router.get('/constraints', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.listConstraintProfiles(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:ListConstraints'); }
});

router.post('/constraints', requirePermission(PERMISSIONS.TIMETABLE_CONSTRAINTS_MANAGE), async (req, res) => {
  try {
    const out = await ttModule.upsertConstraintProfile(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:SaveConstraint'); }
});

// ─── Automatic Constraint-Based Generation Jobs & Candidates ─────────────
router.get('/generation/jobs', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.listGenerationJobs(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:ListJobs'); }
});

router.post('/generation/jobs', requirePermission(PERMISSIONS.TIMETABLE_GENERATION_EXECUTE), async (req, res) => {
  try {
    const out = await ttModule.startGenerationJob(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:StartJob'); }
});

router.get('/generation/jobs/:jobId', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.getGenerationJob(await resolveAdminTenant(req), req.params.jobId);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:GetJob'); }
});

router.post('/generation/jobs/:jobId/cancel', requirePermission(PERMISSIONS.TIMETABLE_GENERATION_EXECUTE), async (req, res) => {
  try {
    const out = await ttModule.cancelGenerationJob(await resolveAdminTenant(req), req.params.jobId);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:CancelJob'); }
});

router.post('/generation/jobs/:jobId/select', requirePermission(PERMISSIONS.TIMETABLE_CREATE), async (req, res) => {
  try {
    const out = await ttModule.selectCandidateAsDraft(await resolveAdminTenant(req), req.params.jobId, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:SelectCandidate'); }
});

// ─── Import & Export ────────────────────────────────────────────────────
router.get('/import/template', requirePermission(PERMISSIONS.TIMETABLE_IMPORT), (req, res) => {
  const tpl = ttModule.getTemplateCsv();
  res.setHeader('Content-disposition', `attachment; filename=${tpl.filename}`);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  return res.send(tpl.content);
});

router.post('/import/preview', requirePermission(PERMISSIONS.TIMETABLE_IMPORT), async (req, res) => {
  try {
    const out = await ttModule.previewTimetableImport(await resolveAdminTenant(req), req.body?.rows);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:ImportPreview'); }
});

router.post('/import/confirm', requirePermission(PERMISSIONS.TIMETABLE_IMPORT), async (req, res) => {
  try {
    const out = await ttModule.confirmTimetableImport(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:ImportConfirm'); }
});

router.get('/export', requirePermission(PERMISSIONS.TIMETABLE_EXPORT), async (req, res) => {
  try {
    const out = await ttModule.exportTimetableReport(await resolveAdminTenant(req), req.query);
    if (out.status !== 200) return res.status(out.status).json(out.body);
    res.setHeader('Content-disposition', `attachment; filename=${out.filename}`);
    res.set('Content-Type', out.contentType);
    return res.send(out.content);
  } catch (err) { reportInternalError(res, err, 'Timetable:Export'); }
});

// ─── Schedule Exceptions, Emergency Closures & Bulk Occurrence Actions ──
router.get('/exceptions', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.listExceptions(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:ListExceptions'); }
});

router.post('/makeup', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_CREATE), async (req, res) => {
  try {
    const out = await ttModule.createMakeupOccurrence(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:CreateMakeup'); }
});

router.post('/emergency-closure', requirePermission(PERMISSIONS.TIMETABLE_EMERGENCY_MANAGE), async (req, res) => {
  try {
    const out = await ttModule.applyEmergencyOrHolidayClosure(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:EmergencyClosure'); }
});

router.post('/occurrences/bulk', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_RESCHEDULE), async (req, res) => {
  try {
    const out = await ttModule.applyBulkOccurrenceOperation(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:BulkOccurrences'); }
});

router.post('/occurrences/:id/reschedule', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_RESCHEDULE), async (req, res) => {
  try {
    const out = await ttModule.rescheduleOccurrence(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:RescheduleOcc'); }
});

router.post('/occurrences/:id/cancel', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_CANCEL), async (req, res) => {
  try {
    const out = await ttModule.cancelOrRestoreOccurrence(await resolveAdminTenant(req), req.params.id, 'cancel', req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:CancelOcc'); }
});

router.post('/occurrences/:id/restore', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_CANCEL), async (req, res) => {
  try {
    const out = await ttModule.cancelOrRestoreOccurrence(await resolveAdminTenant(req), req.params.id, 'restore', req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:RestoreOcc'); }
});

router.post('/occurrences/:id/substitute', requirePermission(PERMISSIONS.TIMETABLE_SUBSTITUTIONS_MANAGE), async (req, res) => {
  try {
    const out = await ttModule.assignSubstituteToOccurrence(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:SubstituteOcc'); }
});

// ─── Recurring Rules / Drag-and-Drop Moves / Locks ──────────────────────
router.get('/rules/:id/preview', requirePermission(PERMISSIONS.TIMETABLE_READ), async (req, res) => {
  try {
    const out = await ttModule.previewRuleOccurrences(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:PreviewRule'); }
});

router.patch('/rules/:id', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_UPDATE), async (req, res) => {
  try {
    const out = await ttModule.moveOrUpdateRule(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:UpdateRule'); }
});

router.post('/rules/:id/duplicate', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_CREATE), async (req, res) => {
  try {
    const out = await ttModule.deleteOrDuplicateRule(await resolveAdminTenant(req), req.params.id, 'duplicate', actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:DuplicateRule'); }
});

router.delete('/rules/:id', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_UPDATE), async (req, res) => {
  try {
    const out = await ttModule.deleteOrDuplicateRule(await resolveAdminTenant(req), req.params.id, 'delete', actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:DeleteRule'); }
});

// ─── Timetable Versions, Comparison, Approval & Publication ─────────────
router.get('/versions', requirePermission(PERMISSIONS.TIMETABLE_VERSIONS_READ), async (req, res) => {
  try {
    const out = await ttModule.listVersions(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:ListVersions'); }
});

router.post('/versions', requirePermission(PERMISSIONS.TIMETABLE_CREATE), async (req, res) => {
  try {
    const out = await ttModule.createVersion(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:CreateVersion'); }
});

router.post('/versions/compare', requirePermission(PERMISSIONS.TIMETABLE_VERSIONS_READ), async (req, res) => {
  try {
    const out = await ttModule.compareVersions(await resolveAdminTenant(req), req.body?.base_version_id, req.body?.target_version_id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:CompareVersions'); }
});

router.get('/versions/:id', requirePermission(PERMISSIONS.TIMETABLE_VERSIONS_READ), async (req, res) => {
  try {
    const out = await ttModule.getVersionDetail(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:GetVersion'); }
});

router.post('/versions/:id/rules', requirePermission(PERMISSIONS.TIMETABLE_LECTURES_CREATE), async (req, res) => {
  try {
    const out = await ttModule.createRule(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:CreateRule'); }
});

router.post('/versions/:id/:action', async (req, res) => {
  try {
    const act = req.params.action;
    const needed = act === 'validate' ? PERMISSIONS.TIMETABLE_VALIDATE
      : act === 'approve' ? PERMISSIONS.TIMETABLE_APPROVE
      : act === 'publish' ? PERMISSIONS.TIMETABLE_PUBLISH
      : act === 'archive' ? PERMISSIONS.TIMETABLE_ARCHIVE
      : PERMISSIONS.TIMETABLE_UPDATE;
    return requirePermission(needed)(req, res, async () => {
      const out = await ttModule.transitionVersion(await resolveAdminTenant(req), req.params.id, act, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Timetable:TransitionVersion'); }
});

router.delete('/versions/:id', requirePermission(PERMISSIONS.TIMETABLE_ARCHIVE), async (req, res) => {
  try {
    const out = await ttModule.deleteDraftVersion(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Timetable:DeleteVersion'); }
});

module.exports = router;
