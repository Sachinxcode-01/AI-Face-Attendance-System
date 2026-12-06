'use strict';

const express = require('express');
const router = express.Router();

const { authenticate, requireRole } = require('../../../../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../../../../shared/security/rbac');
const { resolveAdminTenant } = require('../../../../utils/tenantScope');
const reportInternalError = require('../../../../utils/httpError');
const enrolmentModule = require('../../../../modules/enrolment');

const READ_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
router.use(authenticate, requireRole(READ_ROLES));

function actorCtx(req) {
  return { email: req.userEmail, role: req.userRole, ip: req.ip };
}

function sendCsv(res, csv, filename) {
  res.setHeader('Content-disposition', `attachment; filename=${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  return res.send(csv);
}

// ─── Dashboard, Validation & Student Academic History ───────────────────
router.get('/dashboard', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.getEnrolmentDashboard(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:Dashboard'); }
});

router.get('/validation', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.runEnrolmentValidation(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:Validation'); }
});

router.get('/students/:id/history', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.getStudentAcademicHistory(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:History'); }
});

// ─── Student Admissions ─────────────────────────────────────────────────
router.get('/admissions/export', requirePermission(PERMISSIONS.ENROLMENTS_EXPORT), async (req, res) => {
  try {
    const out = await enrolmentModule.exportAdmissionsCsv(await resolveAdminTenant(req));
    if (out.status !== 200) return res.status(out.status).json(out.body);
    return sendCsv(res, out.csv, 'admissions');
  } catch (err) { reportInternalError(res, err, 'Enrolment:ExportAdmissions'); }
});

router.get('/admissions', requirePermission(PERMISSIONS.ADMISSIONS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listAdmissions(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ListAdmissions'); }
});

router.post('/admissions', requirePermission(PERMISSIONS.ADMISSIONS_CREATE), async (req, res) => {
  try {
    const out = await enrolmentModule.createAdmission(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:CreateAdmission'); }
});

router.patch('/admissions/:id', requirePermission(PERMISSIONS.ADMISSIONS_UPDATE), async (req, res) => {
  try {
    const out = await enrolmentModule.updateAdmission(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:UpdateAdmission'); }
});

router.post('/admissions/:id/:action', async (req, res) => {
  try {
    const act = req.params.action;
    const needed = act === 'approve' || act === 'reject' ? PERMISSIONS.ADMISSIONS_APPROVE : PERMISSIONS.ADMISSIONS_UPDATE;
    return requirePermission(needed)(req, res, async () => {
      const out = await enrolmentModule.transitionAdmission(await resolveAdminTenant(req), req.params.id, act, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Enrolment:TransitionAdmission'); }
});

// ─── Institutional Identifiers & Atomic Roll Allocation ─────────────────
router.get('/identifiers/policy', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.getIdentifierPolicy(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:GetIdPolicy'); }
});

router.patch('/identifiers/policy', requirePermission(PERMISSIONS.IDENTIFIERS_ASSIGN), async (req, res) => {
  try {
    const out = await enrolmentModule.updateIdentifierPolicy(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:UpdateIdPolicy'); }
});

router.post('/identifiers/preview', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.previewIdentifiers(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:PreviewIds'); }
});

router.get('/identifiers/check', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.checkAvailability(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:CheckId'); }
});

router.post('/identifiers/assign', requirePermission(PERMISSIONS.IDENTIFIERS_ASSIGN), async (req, res) => {
  try {
    const out = await enrolmentModule.assignIdentifier(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:AssignId'); }
});

router.post('/identifiers/bulk-allocate', requirePermission(PERMISSIONS.IDENTIFIERS_ASSIGN), async (req, res) => {
  try {
    const out = await enrolmentModule.bulkAllocateRollNumbers(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:BulkAllocateIds'); }
});

router.get('/identifiers/history', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listIdentifierRecords(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:IdHistory'); }
});

router.get('/identifiers/export', requirePermission(PERMISSIONS.ENROLMENTS_EXPORT), async (req, res) => {
  try {
    const out = await enrolmentModule.exportIdentifiersCsv(await resolveAdminTenant(req));
    if (out.status !== 200) return res.status(out.status).json(out.body);
    return sendCsv(res, out.csv, 'student_identifiers');
  } catch (err) { reportInternalError(res, err, 'Enrolment:ExportIds'); }
});

// ─── Academic Enrolment CRUD & Lifecycle ────────────────────────────────
router.get('/enrolments/export', requirePermission(PERMISSIONS.ENROLMENTS_EXPORT), async (req, res) => {
  try {
    const out = await enrolmentModule.exportEnrolmentsCsv(await resolveAdminTenant(req), req.query);
    if (out.status !== 200) return res.status(out.status).json(out.body);
    return sendCsv(res, out.csv, 'academic_enrolments');
  } catch (err) { reportInternalError(res, err, 'Enrolment:ExportEnrolments'); }
});

router.get('/enrolments', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listEnrolments(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ListEnrolments'); }
});

router.post('/enrolments', requirePermission(PERMISSIONS.ENROLMENTS_CREATE), async (req, res) => {
  try {
    const out = await enrolmentModule.createEnrolment(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:CreateEnrolment'); }
});

router.post('/enrolments/:id/:action', async (req, res) => {
  try {
    const act = req.params.action;
    const needed = act === 'activate' ? PERMISSIONS.ENROLMENTS_ACTIVATE : act === 'archive' || act === 'restore' ? PERMISSIONS.ENROLMENTS_ARCHIVE : PERMISSIONS.ENROLMENTS_UPDATE;
    return requirePermission(needed)(req, res, async () => {
      const out = await enrolmentModule.transitionEnrolmentLifecycle(await resolveAdminTenant(req), req.params.id, act, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Enrolment:TransitionEnrolment'); }
});

router.delete('/enrolments/:id', requirePermission(PERMISSIONS.ENROLMENTS_ARCHIVE), async (req, res) => {
  try {
    const out = await enrolmentModule.deleteEnrolment(await resolveAdminTenant(req), req.params.id, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:DeleteEnrolment'); }
});

// ─── Section Allocation & Subject Registration ──────────────────────────
router.post('/students/:id/assign-section', requirePermission(PERMISSIONS.SECTIONS_ASSIGN_STUDENT), async (req, res) => {
  try {
    const out = await enrolmentModule.assignStudentSection(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:AssignSection'); }
});

router.post('/sections/bulk-assign', requirePermission(PERMISSIONS.SECTIONS_ASSIGN_STUDENT), async (req, res) => {
  try {
    const out = await enrolmentModule.bulkAssignSections(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:BulkAssignSection'); }
});

router.get('/offerings', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listEligibleOfferings(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:Offerings'); }
});

router.get('/students/:id/subjects', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listSubjectRegistrations(await resolveAdminTenant(req), req.params.id, req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:StudentSubjects'); }
});

router.post('/students/:id/register-subject', requirePermission(PERMISSIONS.SUBJECTS_REGISTER_STUDENT), async (req, res) => {
  try {
    const out = await enrolmentModule.registerStudentSubject(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:RegisterSubject'); }
});

router.post('/registrations/:id/end', requirePermission(PERMISSIONS.SUBJECTS_REGISTER_STUDENT), async (req, res) => {
  try {
    const out = await enrolmentModule.endSubjectRegistration(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:EndRegistration'); }
});

// ─── Academic Transfers ─────────────────────────────────────────────────
router.get('/transfers', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listTransfers(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ListTransfers'); }
});

router.post('/transfers/preview', requirePermission(PERMISSIONS.TRANSFERS_PREVIEW), async (req, res) => {
  try {
    const out = await enrolmentModule.previewTransfer(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:PreviewTransfer'); }
});

router.post('/transfers/confirm', requirePermission(PERMISSIONS.TRANSFERS_EXECUTE), async (req, res) => {
  try {
    const executeImmediately = req.body?.execute_immediately !== false;
    const out = await enrolmentModule.createOrExecuteTransfer(await resolveAdminTenant(req), req.body || {}, actorCtx(req), { executeImmediately });
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ConfirmTransfer'); }
});

router.post('/transfers/:id/:action', async (req, res) => {
  try {
    const act = req.params.action;
    const needed = act === 'execute' ? PERMISSIONS.TRANSFERS_EXECUTE : PERMISSIONS.TRANSFERS_APPROVE;
    return requirePermission(needed)(req, res, async () => {
      const out = await enrolmentModule.transitionTransfer(await resolveAdminTenant(req), req.params.id, act, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Enrolment:TransitionTransfer'); }
});

// ─── Progression, Bulk Promotion & Repeat Semester ──────────────────────
router.get('/progression', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listProgressions(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ListProgression'); }
});

router.post('/progression/preview', requirePermission(PERMISSIONS.PROGRESSION_PREVIEW), async (req, res) => {
  try {
    const out = await enrolmentModule.previewProgression(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:PreviewProgression'); }
});

router.post('/progression/confirm', requirePermission(PERMISSIONS.PROGRESSION_EXECUTE), async (req, res) => {
  try {
    const out = await enrolmentModule.confirmProgression(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ConfirmProgression'); }
});

router.post('/progression/:batchId/retry', requirePermission(PERMISSIONS.PROGRESSION_EXECUTE), async (req, res) => {
  try {
    const out = await enrolmentModule.retryFailedBatch(await resolveAdminTenant(req), req.params.batchId, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:RetryProgression'); }
});

router.post('/students/:id/repeat-term', requirePermission(PERMISSIONS.PROGRESSION_EXECUTE), async (req, res) => {
  try {
    const out = await enrolmentModule.confirmProgression(await resolveAdminTenant(req), { ...(req.body || {}), student_ids: [req.params.id], progression_type: 'repeat' }, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:RepeatTerm'); }
});

// ─── Academic Holds, Withdrawal, Break, Re-admission & Completion ───────
router.get('/holds', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listHolds(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ListHolds'); }
});

router.post('/holds', requirePermission(PERMISSIONS.ACADEMIC_HOLDS_MANAGE), async (req, res) => {
  try {
    const out = await enrolmentModule.createHold(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:CreateHold'); }
});

router.post('/holds/:id/:action', requirePermission(PERMISSIONS.ACADEMIC_HOLDS_MANAGE), async (req, res) => {
  try {
    const out = await enrolmentModule.resolveHold(await resolveAdminTenant(req), req.params.id, req.params.action, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ResolveHold'); }
});

router.post('/students/:id/withdraw', requirePermission(PERMISSIONS.ENROLMENTS_WITHDRAW), async (req, res) => {
  try {
    const out = await enrolmentModule.withdrawStudent(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:Withdraw'); }
});

router.post('/students/:id/break', requirePermission(PERMISSIONS.ENROLMENTS_UPDATE), async (req, res) => {
  try {
    const mode = req.body?.mode === 'end' ? 'end' : 'start';
    const out = await enrolmentModule.manageAcademicBreak(await resolveAdminTenant(req), req.params.id, mode, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:Break'); }
});

router.post('/students/:id/readmit', requirePermission(PERMISSIONS.ENROLMENTS_READMIT), async (req, res) => {
  try {
    const out = await enrolmentModule.readmitStudent(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:Readmit'); }
});

router.get('/completion/export', requirePermission(PERMISSIONS.ENROLMENTS_EXPORT), async (req, res) => {
  try {
    const out = await enrolmentModule.exportCompletionsCsv(await resolveAdminTenant(req));
    if (out.status !== 200) return res.status(out.status).json(out.body);
    return sendCsv(res, out.csv, 'programme_completions');
  } catch (err) { reportInternalError(res, err, 'Enrolment:ExportCompletions'); }
});

router.get('/completion', requirePermission(PERMISSIONS.ENROLMENTS_READ), async (req, res) => {
  try {
    const out = await enrolmentModule.listCompletions(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ListCompletions'); }
});

router.post('/completion/confirm', async (req, res) => {
  try {
    const markGraduation = Boolean(req.body?.mark_graduation);
    const needed = markGraduation ? PERMISSIONS.GRADUATION_RECORD : PERMISSIONS.COMPLETION_APPROVE;
    return requirePermission(needed)(req, res, async () => {
      const out = await enrolmentModule.recordProgrammeCompletion(await resolveAdminTenant(req), req.body || {}, actorCtx(req), { markGraduation });
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Enrolment:ConfirmCompletion'); }
});

// ─── Bulk Enrolment Import ──────────────────────────────────────────────
router.get('/import/template', requirePermission(PERMISSIONS.ENROLMENTS_IMPORT), (req, res) => {
  const tpl = enrolmentModule.getTemplateCsv();
  res.setHeader('Content-disposition', `attachment; filename=${tpl.filename}`);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  return res.send(tpl.content);
});

router.post('/import/preview', requirePermission(PERMISSIONS.ENROLMENTS_IMPORT), async (req, res) => {
  try {
    const out = await enrolmentModule.previewEnrolmentImport(await resolveAdminTenant(req), req.body?.rows);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ImportPreview'); }
});

router.post('/import/confirm', requirePermission(PERMISSIONS.ENROLMENTS_IMPORT), async (req, res) => {
  try {
    const out = await enrolmentModule.confirmEnrolmentImport(await resolveAdminTenant(req), req.body?.rows, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Enrolment:ImportConfirm'); }
});

module.exports = router;
