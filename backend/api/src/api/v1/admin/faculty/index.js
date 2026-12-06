'use strict';

const express = require('express');
const router = express.Router();

const { authenticate, requireRole } = require('../../../../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../../../../shared/security/rbac');
const { resolveAdminTenant } = require('../../../../utils/tenantScope');
const reportInternalError = require('../../../../utils/httpError');
const facultyModule = require('../../../../modules/faculty');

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

// ─── Dashboard, Conflicts, Recommendations & Reports ────────────────────
router.get('/dashboard', requirePermission(PERMISSIONS.FACULTY_WORKLOAD_READ), async (req, res) => {
  try {
    const out = await facultyModule.getFacultyDashboard(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:Dashboard'); }
});

router.get('/conflicts', requirePermission(PERMISSIONS.FACULTY_WORKLOAD_READ), async (req, res) => {
  try {
    const out = await facultyModule.detectFacultyConflicts(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:Conflicts'); }
});

router.post('/recommendations', requirePermission(PERMISSIONS.FACULTY_WORKLOAD_READ), async (req, res) => {
  try {
    const out = await facultyModule.recommendFacultyForOffering(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:Recommendations'); }
});

router.get('/reports/export', requirePermission(PERMISSIONS.FACULTY_EXPORT), async (req, res) => {
  try {
    const reportType = String(req.query.type || 'assignments');
    const out = await facultyModule.exportFacultyReportCsv(await resolveAdminTenant(req), reportType);
    if (out.status !== 200) return res.status(out.status).json(out.body);
    return sendCsv(res, out.csv, `faculty_${reportType}`);
  } catch (err) { reportInternalError(res, err, 'Faculty:Export'); }
});

// ─── Workload Policies ──────────────────────────────────────────────────
router.get('/policies', requirePermission(PERMISSIONS.FACULTY_WORKLOAD_READ), async (req, res) => {
  try {
    const out = await facultyModule.listWorkloadPolicies(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ListPolicies'); }
});

router.post('/policies', requirePermission(PERMISSIONS.FACULTY_WORKLOAD_CONFIGURE), async (req, res) => {
  try {
    const out = await facultyModule.createWorkloadPolicy(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:CreatePolicy'); }
});

router.post('/policies/:id/publish', requirePermission(PERMISSIONS.FACULTY_WORKLOAD_CONFIGURE), async (req, res) => {
  try {
    const out = await facultyModule.publishWorkloadPolicy(await resolveAdminTenant(req), req.params.id, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:PublishPolicy'); }
});

// ─── Department & HOD Appointments ──────────────────────────────────────
router.get('/departments', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.listDepartmentAssignments(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ListDepts'); }
});

router.post('/:id/departments', async (req, res) => {
  try {
    const roleType = req.body?.role_type || 'member';
    const needed = ['hod', 'acting_hod'].includes(roleType) ? PERMISSIONS.FACULTY_HOD_ASSIGN : PERMISSIONS.FACULTY_DEPARTMENTS_ASSIGN;
    return await requirePermission(needed)(req, res, async () => {
      const out = await facultyModule.assignDepartment(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Faculty:AssignDept'); }
});

router.post('/departments/:id/revoke', requirePermission(PERMISSIONS.FACULTY_DEPARTMENTS_ASSIGN), async (req, res) => {
  try {
    const out = await facultyModule.revokeDepartmentAssignment(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:RevokeDept'); }
});

// ─── Subject Eligibility ────────────────────────────────────────────────
router.get('/eligibility', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.listSubjectEligibility(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ListElig'); }
});

router.post('/:id/eligibility', requirePermission(PERMISSIONS.FACULTY_ELIGIBILITY_MANAGE), async (req, res) => {
  try {
    const out = await facultyModule.assignSubjectEligibility(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:GrantElig'); }
});

router.post('/eligibility/:id/remove', requirePermission(PERMISSIONS.FACULTY_ELIGIBILITY_MANAGE), async (req, res) => {
  try {
    const out = await facultyModule.removeSubjectEligibility(await resolveAdminTenant(req), req.params.id, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:RemoveElig'); }
});

// ─── Teaching, Lab & Coordinator Assignments ────────────────────────────
router.get('/assignments', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.listAssignments(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ListAssigns'); }
});

router.post('/:id/assignments', async (req, res) => {
  try {
    const resp = req.body?.responsibility || 'primary_lecturer';
    const needed = ['class_coordinator', 'assistant_coordinator', 'academic_coordinator'].includes(resp)
      ? PERMISSIONS.FACULTY_COORDINATORS_ASSIGN
      : PERMISSIONS.FACULTY_ASSIGNMENTS_CREATE;
    return await requirePermission(needed)(req, res, async () => {
      const out = await facultyModule.createAssignment(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Faculty:CreateAssign'); }
});

router.post('/assignments/bulk', requirePermission(PERMISSIONS.FACULTY_ASSIGNMENTS_CREATE), async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const hasCoordinatorRow = items.some((it) => it && typeof it === 'object' && ['class_coordinator', 'assistant_coordinator', 'academic_coordinator'].includes(it.responsibility));
    if (hasCoordinatorRow) {
      return await requirePermission(PERMISSIONS.FACULTY_COORDINATORS_ASSIGN)(req, res, async () => {
        const out = await facultyModule.bulkCreateAssignments(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
        res.status(out.status).json(out.body);
      });
    }
    const out = await facultyModule.bulkCreateAssignments(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:BulkAssign'); }
});

router.get('/assignments/:id/dependencies', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.getAssignmentDependencies(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:AssignDeps'); }
});

router.post('/assignments/:id/:action', async (req, res) => {
  try {
    const act = req.params.action;
    const needed = act === 'revoke' ? PERMISSIONS.FACULTY_ASSIGNMENTS_REVOKE
      : act === 'archive' || act === 'restore' ? PERMISSIONS.FACULTY_ASSIGNMENTS_ARCHIVE
      : act === 'activate' || act === 'replace' ? PERMISSIONS.FACULTY_ASSIGNMENTS_APPROVE
      : PERMISSIONS.FACULTY_ASSIGNMENTS_UPDATE;
    return await requirePermission(needed)(req, res, async () => {
      const out = await facultyModule.transitionAssignment(await resolveAdminTenant(req), req.params.id, act, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Faculty:TransitionAssign'); }
});

router.delete('/assignments/:id', requirePermission(PERMISSIONS.FACULTY_ASSIGNMENTS_ARCHIVE), async (req, res) => {
  try {
    const out = await facultyModule.deleteAssignment(await resolveAdminTenant(req), req.params.id, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:DeleteAssign'); }
});

// ─── Substitutions ──────────────────────────────────────────────────────
router.get('/substitutions', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.listSubstitutions(await resolveAdminTenant(req), req.query);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ListSubs'); }
});

router.post('/substitutions/preview', requirePermission(PERMISSIONS.FACULTY_SUBSTITUTIONS_CREATE), async (req, res) => {
  try {
    const out = await facultyModule.previewSubstitution(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:PreviewSub'); }
});

router.post('/substitutions/confirm', requirePermission(PERMISSIONS.FACULTY_SUBSTITUTIONS_APPROVE), async (req, res) => {
  try {
    const out = await facultyModule.confirmSubstitution(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ConfirmSub'); }
});

router.post('/substitutions/:id/:action', async (req, res) => {
  try {
    const act = req.params.action;
    const needed = act === 'cancel' || act === 'reject' ? PERMISSIONS.FACULTY_SUBSTITUTIONS_CANCEL : PERMISSIONS.FACULTY_SUBSTITUTIONS_APPROVE;
    return await requirePermission(needed)(req, res, async () => {
      const out = await facultyModule.transitionSubstitution(await resolveAdminTenant(req), req.params.id, act, req.body || {}, actorCtx(req));
      res.status(out.status).json(out.body);
    });
  } catch (err) { reportInternalError(res, err, 'Faculty:TransitionSub'); }
});

// ─── Faculty Department & Campus Transfers ──────────────────────────────
router.get('/transfers', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.listTransfers(await resolveAdminTenant(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ListTransfers'); }
});

router.post('/transfers/preview', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.previewTransfer(await resolveAdminTenant(req), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:PreviewTransfer'); }
});

router.post('/transfers/confirm', requirePermission(PERMISSIONS.FACULTY_TRANSFERS_EXECUTE), async (req, res) => {
  try {
    const out = await facultyModule.confirmTransfer(await resolveAdminTenant(req), req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ConfirmTransfer'); }
});

// ─── Bulk Import ────────────────────────────────────────────────────────
router.get('/import/template', requirePermission(PERMISSIONS.FACULTY_IMPORT), (req, res) => {
  const tpl = facultyModule.getTemplateCsv();
  res.setHeader('Content-disposition', `attachment; filename=${tpl.filename}`);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  return res.send(tpl.content);
});

router.post('/import/preview', requirePermission(PERMISSIONS.FACULTY_IMPORT), async (req, res) => {
  try {
    const out = await facultyModule.previewFacultyImport(await resolveAdminTenant(req), req.body?.rows);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ImportPreview'); }
});

router.post('/import/confirm', requirePermission(PERMISSIONS.FACULTY_IMPORT), async (req, res) => {
  try {
    const out = await facultyModule.confirmFacultyImport(await resolveAdminTenant(req), req.body?.rows, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:ImportConfirm'); }
});

// ─── Individual Faculty Workload, Availability & 360 Timeline ───────────
router.get('/:id/workload', requirePermission(PERMISSIONS.FACULTY_WORKLOAD_READ), async (req, res) => {
  try {
    const out = await facultyModule.calculateFacultyWorkload(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:Workload'); }
});

router.get('/:id/availability', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.getAvailability(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:GetAvail'); }
});

router.put('/:id/availability', requirePermission(PERMISSIONS.FACULTY_AVAILABILITY_MANAGE), async (req, res) => {
  try {
    const out = await facultyModule.upsertAvailability(await resolveAdminTenant(req), req.params.id, req.body || {}, actorCtx(req));
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:PutAvail'); }
});

router.get('/:id/history', requirePermission(PERMISSIONS.FACULTY_READ), async (req, res) => {
  try {
    const out = await facultyModule.getFacultyDetailAndHistory(await resolveAdminTenant(req), req.params.id);
    res.status(out.status).json(out.body);
  } catch (err) { reportInternalError(res, err, 'Faculty:History'); }
});

module.exports = router;
