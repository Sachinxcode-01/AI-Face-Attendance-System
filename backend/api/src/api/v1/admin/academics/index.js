'use strict';

const express = require('express');
const router = express.Router();

const { authenticate, requireRole } = require('../../../../middleware/auth');
const { resolveAdminTenant } = require('../../../../utils/tenantScope');
const academicsModule = require('../../../../modules/academics');
const { getHierarchyOptions } = require('../../../../modules/academics/academics.relationships');
const reportInternalError = require('../../../../utils/httpError');

const ADMIN_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
const WRITE_ROLES = ['admin', 'super_admin', 'principal'];

const RESOURCE_KEYS = new Set([
  'campuses', 'departments', 'programmes', 'courses', 'curricula',
  'subjects', 'offerings', 'sections', 'classrooms', 'academic-years',
  'terms', 'cohorts', 'calendar',
]);

// ─── Dashboard, Hierarchy Options, Validation & Import/Export (BEFORE :resource!) ─
router.get('/dashboard', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const data = await academicsModule.getAcademicDashboard(tenant);
    res.json(data);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Dashboard');
  }
});

router.get('/hierarchy-options', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const options = await getHierarchyOptions(tenant, req.query);
    res.json({ success: true, ...options });
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:HierarchyOptions');
  }
});

router.get('/validation', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const result = await academicsModule.runAcademicValidation(tenant);
    res.json({ success: true, ...result });
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Validation');
  }
});

router.get('/import/template', authenticate, requireRole(ADMIN_ROLES), (req, res) => {
  const tpl = academicsModule.getAcademicImportTemplate(req.query.type || 'departments');
  res.setHeader('Content-disposition', `attachment; filename=${tpl.filename}`);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.send(tpl.content);
});

router.post('/import/preview', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const { resource_type, rows, csv_text } = req.body || {};
    const outcome = await academicsModule.previewAcademicImport({ resourceType: resource_type, rows, csvText: csv_text, tenant });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:ImportPreview');
  }
});

router.post('/import/confirm', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const { resource_type, rows, csv_text } = req.body || {};
    const outcome = await academicsModule.confirmAcademicImport({
      resourceType: resource_type,
      rows,
      csvText: csv_text,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:ImportConfirm');
  }
});

router.get('/export', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const resourceKey = String(req.query.resource_type || 'departments').toLowerCase();
    if (!RESOURCE_KEYS.has(resourceKey)) return res.status(400).json({ detail: 'Invalid resource_type.' });
    const tenant = await resolveAdminTenant(req);
    const list = await academicsModule.listAcademicResource(resourceKey, tenant, { ...req.query, page: 1, limit: 200 });
    const out = await academicsModule.exportAcademicResources({
      resourceType: resourceKey,
      records: list.records || [],
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      format: req.query.format || 'csv',
      ip: req.ip,
    });
    res.setHeader('Content-disposition', `attachment; filename=${out.filename}`);
    res.set('Content-Type', out.mime);
    res.send(out.content);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Export');
  }
});

// ─── Unified Parameterized CRUD & Lifecycle Operations ────────────────
router.get('/:resource', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const tenant = await resolveAdminTenant(req);
    const result = await academicsModule.listAcademicResource(resource, tenant, req.query);
    if (result.status && result.status !== 200) return res.status(result.status).json(result);
    res.json(result);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:List');
  }
});

router.post('/:resource', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const tenant = await resolveAdminTenant(req);
    const outcome = await academicsModule.createAcademicResource(resource, req.body || {}, tenant, req.userEmail, req.userRole, req.ip);
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Create');
  }
});

router.post('/:resource/bulk', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const tenant = await resolveAdminTenant(req);
    const { ids, action } = req.body || {};
    const outcome = await academicsModule.bulkAcademicAction(resource, ids, action, tenant, req.userEmail, req.userRole, req.ip);
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Bulk');
  }
});

router.get('/:resource/:id/dependencies', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const depMap = {
      campuses: 'campus', departments: 'department', programmes: 'course', courses: 'course',
      curricula: 'curriculum', subjects: 'subject', offerings: 'subject_offering',
      sections: 'section', classrooms: 'classroom', 'academic-years': 'academic_year',
      terms: 'academic_term', cohorts: 'cohort', calendar: 'calendar_event',
    };
    const tenant = await resolveAdminTenant(req);
    const deps = await academicsModule.inspectAcademicDependencies(depMap[resource], req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid resource ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'Resource not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden: Cross-institution access denied.' });
    res.json({ success: true, ...deps });
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Dependencies');
  }
});

router.get('/:resource/:id', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const tenant = await resolveAdminTenant(req);
    const outcome = await academicsModule.getAcademicDetail(resource, req.params.id, tenant);
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Detail');
  }
});

router.patch('/:resource/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const tenant = await resolveAdminTenant(req);
    const outcome = await academicsModule.updateAcademicResource(resource, req.params.id, req.body || {}, tenant, req.userEmail, req.userRole, req.ip);
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Update');
  }
});

router.post('/:resource/:id/:action', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const tenant = await resolveAdminTenant(req);
    const outcome = await academicsModule.transitionAcademicResource(
      resource, req.params.id, req.params.action, req.body || {}, tenant, req.userEmail, req.userRole, req.ip
    );
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Action');
  }
});

router.delete('/:resource/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const resource = String(req.params.resource).toLowerCase();
    if (!RESOURCE_KEYS.has(resource)) return res.status(404).json({ detail: `Unknown academic resource "${resource}"` });
    const tenant = await resolveAdminTenant(req);
    const outcome = await academicsModule.deleteAcademicResource(resource, req.params.id, tenant, req.userEmail, req.userRole, req.ip);
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AcademicsV1:Delete');
  }
});

module.exports = router;
