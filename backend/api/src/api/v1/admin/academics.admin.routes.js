'use strict';

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

const Department = require('../../../models/Department');
const Course = require('../../../models/Course');
const Subject = require('../../../models/Subject');
const Section = require('../../../models/Section');
const AcademicYear = require('../../../models/AcademicYear');
const Holiday = require('../../../models/Holiday');
const Timetable = require('../../../models/Timetable');
const User = require('../../../models/User');

const { authenticate, requireRole } = require('../../../middleware/auth');
const { resolveAdminTenant } = require('../../../utils/tenantScope');
const auditService = require('../../../services/auditService');
const cache = require('../../../utils/cache');
const { evaluateDependencies } = require('../../../modules/admin/dependency.service');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../../../modules/admin/interconnection.service');
const reportInternalError = require('../../../utils/httpError');

const ADMIN_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
const WRITE_ROLES = ['admin', 'super_admin', 'principal'];

// ─── Departments Lifecycle ────────────────────────────────────────────
router.post('/departments/:id/archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await evaluateDependencies('department', req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid department ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'Department not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden.' });
    if (!deps.safeToArchive) {
      return res.status(409).json({
        detail: `Cannot archive department with active dependencies (${deps.blockingReasons.join(', ')}). Reassign them first.`,
        dependencies: deps.summary,
      });
    }
    const updated = await Department.findByIdAndUpdate(req.params.id, { $set: { status: 'archived', archived_at: new Date() } }, { returnDocument: 'after' }).lean();
    await auditService.log('DEPARTMENT_ARCHIVED', req.userEmail, req.userRole, { department_id: req.params.id, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: req.params.id, collegeId: tenant.collegeId });
    res.json({ success: true, department: { ...updated, id: updated._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ArchiveDept');
  }
});

router.post('/departments/:id/restore', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const dept = await Department.findById(req.params.id);
    if (!dept) return res.status(404).json({ detail: 'Department not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && dept.college_id.toString() !== tenant.collegeId) {
      return res.status(403).json({ detail: 'Forbidden.' });
    }
    dept.status = 'active';
    dept.archived_at = null;
    await dept.save();
    await auditService.log('DEPARTMENT_RESTORED', req.userEmail, req.userRole, { department_id: dept._id.toString(), college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: dept._id.toString(), collegeId: tenant.collegeId });
    res.json({ success: true, department: { ...dept.toObject(), id: dept._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:RestoreDept');
  }
});

// ─── Courses Update / Archive / Restore / Delete ──────────────────────
router.patch('/courses/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid course ID.' });
    const tenant = await resolveAdminTenant(req);
    const course = await Course.findById(id);
    if (!course) return res.status(404).json({ detail: 'Course not found.' });
    const dept = await Department.findById(course.department_id).lean();
    if (!tenant.isSuperAdmin && tenant.collegeId && (!dept || dept.college_id.toString() !== tenant.collegeId)) {
      return res.status(403).json({ detail: 'Forbidden.' });
    }
    if (typeof req.body.name === 'string' && req.body.name.trim()) course.name = req.body.name.trim();
    if (typeof req.body.code === 'string' && req.body.code.trim()) course.code = req.body.code.trim().toUpperCase();
    if (req.body.credits !== undefined) course.credits = Number(req.body.credits) || course.credits;
    if (req.body.duration_years !== undefined) course.duration_years = Number(req.body.duration_years) || course.duration_years;
    if (req.body.total_semesters !== undefined) course.total_semesters = Number(req.body.total_semesters) || course.total_semesters;
    await course.save();
    await auditService.log('COURSE_UPDATED', req.userEmail, req.userRole, { course_id: id, code: course.code, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: id, collegeId: tenant.collegeId });
    res.json({ success: true, course: { ...course.toObject(), id: course._id.toString() } });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ detail: 'Course code already exists in this department.' });
    reportInternalError(res, err, 'AdminAcademics:UpdateCourse');
  }
});

router.post('/courses/:id/archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await evaluateDependencies('course', req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid course ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'Course not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden.' });
    const updated = await Course.findByIdAndUpdate(req.params.id, { $set: { status: 'archived', archived_at: new Date() } }, { returnDocument: 'after' }).lean();
    await auditService.log('COURSE_ARCHIVED', req.userEmail, req.userRole, { course_id: req.params.id, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: req.params.id, collegeId: tenant.collegeId });
    res.json({ success: true, course: { ...updated, id: updated._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ArchiveCourse');
  }
});

router.post('/courses/:id/restore', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ detail: 'Course not found.' });
    const dept = await Department.findById(course.department_id).lean();
    if (!tenant.isSuperAdmin && tenant.collegeId && (!dept || dept.college_id.toString() !== tenant.collegeId)) {
      return res.status(403).json({ detail: 'Forbidden.' });
    }
    course.status = 'active';
    course.archived_at = null;
    await course.save();
    res.json({ success: true, course: { ...course.toObject(), id: course._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:RestoreCourse');
  }
});

router.delete('/courses/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await evaluateDependencies('course', req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid course ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'Course not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden.' });
    if (!deps.safeToDelete) {
      return res.status(409).json({ detail: `Cannot delete course: ${deps.blockingReasons.join(', ')}. Archive instead.`, dependencies: deps.summary });
    }
    await Course.findByIdAndDelete(req.params.id);
    await auditService.log('COURSE_DELETED', req.userEmail, req.userRole, { course_id: req.params.id, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: req.params.id, collegeId: tenant.collegeId });
    res.json({ success: true });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:DeleteCourse');
  }
});

// ─── Subjects CRUD & Lifecycle ────────────────────────────────────────
router.get('/subjects', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = tenant.collegeId ? { college_id: tenant.collegeId } : {};
    if (req.query.department_id && mongoose.Types.ObjectId.isValid(req.query.department_id)) filter.department_id = req.query.department_id;
    if (req.query.status && req.query.status !== 'all') filter.status = String(req.query.status);
    const subjects = await Subject.find(filter).populate('department_id', 'name code').populate('course_id', 'name code').sort({ code: 1 }).lean();
    res.json({ success: true, subjects: subjects.map((s) => ({ ...s, id: s._id.toString() })) });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ListSubjects');
  }
});

router.post('/subjects', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    if (!tenant.collegeId) return res.status(400).json({ detail: 'Institution required.' });
    const { department_id, course_id, name, code, semester, category, delivery_mode, credits, attendance_threshold, assigned_teachers } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(department_id) || !name || !code) {
      return res.status(400).json({ detail: 'department_id, name, and code are required.' });
    }
    const dept = await Department.findById(department_id).lean();
    if (!dept || (!tenant.isSuperAdmin && dept.college_id.toString() !== tenant.collegeId)) {
      return res.status(403).json({ detail: 'Invalid or cross-institution department.' });
    }
    const subject = await Subject.create({
      college_id: tenant.collegeId,
      department_id,
      course_id: mongoose.Types.ObjectId.isValid(course_id) ? course_id : null,
      name: String(name).trim(),
      code: String(code).trim().toUpperCase(),
      semester: Number(semester) || 1,
      category: category || 'core',
      delivery_mode: delivery_mode || 'theory',
      credits: Number(credits) || 3,
      attendance_threshold: attendance_threshold !== undefined && attendance_threshold !== '' ? Number(attendance_threshold) : null,
      assigned_teachers: Array.isArray(assigned_teachers) ? assigned_teachers.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : [],
    });
    await auditService.log('SUBJECT_CREATED', req.userEmail, req.userRole, { subject_id: subject._id.toString(), code: subject.code, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: subject._id.toString(), collegeId: tenant.collegeId });
    res.status(201).json({ success: true, subject: { ...subject.toObject(), id: subject._id.toString() } });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ detail: 'Subject code already exists in this institution.' });
    reportInternalError(res, err, 'AdminAcademics:CreateSubject');
  }
});

router.patch('/subjects/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid subject ID.' });
    const tenant = await resolveAdminTenant(req);
    const subject = await Subject.findById(id);
    if (!subject) return res.status(404).json({ detail: 'Subject not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && subject.college_id.toString() !== tenant.collegeId) {
      return res.status(403).json({ detail: 'Forbidden.' });
    }
    for (const f of ['name', 'category', 'delivery_mode', 'status']) {
      if (typeof req.body[f] === 'string' && req.body[f].trim()) subject[f] = req.body[f].trim();
    }
    if (typeof req.body.code === 'string' && req.body.code.trim()) subject.code = req.body.code.trim().toUpperCase();
    if (req.body.semester !== undefined) subject.semester = Number(req.body.semester) || subject.semester;
    if (req.body.credits !== undefined) subject.credits = Number(req.body.credits) || subject.credits;
    if (req.body.attendance_threshold !== undefined) {
      subject.attendance_threshold = req.body.attendance_threshold === null || req.body.attendance_threshold === '' ? null : Number(req.body.attendance_threshold);
      subject.policy_version = (subject.policy_version || 1) + 1;
    }
    if (Array.isArray(req.body.assigned_teachers)) {
      subject.assigned_teachers = req.body.assigned_teachers.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
    }
    await subject.save();
    await auditService.log('SUBJECT_UPDATED', req.userEmail, req.userRole, { subject_id: id, code: subject.code, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: id, collegeId: tenant.collegeId });
    res.json({ success: true, subject: { ...subject.toObject(), id: subject._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:UpdateSubject');
  }
});

router.post('/subjects/:id/archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const subject = await Subject.findById(req.params.id);
    if (!subject) return res.status(404).json({ detail: 'Subject not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && subject.college_id.toString() !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    subject.status = 'archived';
    subject.archived_at = new Date();
    await subject.save();
    res.json({ success: true, subject: { ...subject.toObject(), id: subject._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ArchiveSubject');
  }
});

router.post('/subjects/:id/restore', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const subject = await Subject.findById(req.params.id);
    if (!subject) return res.status(404).json({ detail: 'Subject not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && subject.college_id.toString() !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    subject.status = 'active';
    subject.archived_at = null;
    await subject.save();
    res.json({ success: true, subject: { ...subject.toObject(), id: subject._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:RestoreSubject');
  }
});

router.delete('/subjects/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await evaluateDependencies('subject', req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid subject ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'Subject not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden.' });
    if (!deps.safeToDelete) {
      return res.status(409).json({ detail: `Cannot delete subject: ${deps.blockingReasons.join(', ')}. Archive instead.`, dependencies: deps.summary });
    }
    await Subject.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:DeleteSubject');
  }
});

// ─── Sections Lifecycle ───────────────────────────────────────────────
router.patch('/sections/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid section ID.' });
    const tenant = await resolveAdminTenant(req);
    const sec = await Section.findById(id);
    if (!sec) return res.status(404).json({ detail: 'Section not found.' });
    const course = await Course.findById(sec.course_id).lean();
    const dept = course ? await Department.findById(course.department_id).lean() : null;
    if (!tenant.isSuperAdmin && tenant.collegeId && (!dept || dept.college_id.toString() !== tenant.collegeId)) return res.status(403).json({ detail: 'Forbidden.' });

    if (typeof req.body.name === 'string' && req.body.name.trim()) sec.name = req.body.name.trim();
    if (req.body.semester !== undefined) sec.semester = Number(req.body.semester) || sec.semester;
    if (typeof req.body.academic_year === 'string' && req.body.academic_year.trim()) sec.academic_year = req.body.academic_year.trim();
    if (req.body.coordinator_email !== undefined) sec.coordinator_email = req.body.coordinator_email ? String(req.body.coordinator_email).trim().toLowerCase() : null;
    if (typeof req.body.classroom === 'string') sec.classroom = req.body.classroom.trim();
    if (req.body.capacity !== undefined) sec.capacity = Number(req.body.capacity) || sec.capacity;
    await sec.save();
    res.json({ success: true, section: { ...sec.toObject(), id: sec._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:UpdateSection');
  }
});

router.post('/sections/:id/archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await evaluateDependencies('section', req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid section ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'Section not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden.' });
    const updated = await Section.findByIdAndUpdate(req.params.id, { $set: { status: 'archived', archived_at: new Date() } }, { returnDocument: 'after' }).lean();
    res.json({ success: true, section: { ...updated, id: updated._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ArchiveSection');
  }
});

router.post('/sections/:id/restore', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await evaluateDependencies('section', req.params.id, tenant);
    if (!deps.found) return res.status(404).json({ detail: 'Section not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden.' });
    const updated = await Section.findByIdAndUpdate(req.params.id, { $set: { status: 'active', archived_at: null } }, { returnDocument: 'after' }).lean();
    res.json({ success: true, section: { ...updated, id: updated._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:RestoreSection');
  }
});

router.delete('/sections/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await evaluateDependencies('section', req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid section ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'Section not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden.' });
    if (!deps.safeToDelete) {
      return res.status(409).json({ detail: `Cannot delete section: ${deps.blockingReasons.join(', ')}. Archive instead.`, dependencies: deps.summary });
    }
    await Section.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:DeleteSection');
  }
});

// ─── Academic Years CRUD & Lifecycle ──────────────────────────────────
router.get('/academic-years', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = tenant.collegeId ? { college_id: tenant.collegeId } : {};
    const years = await AcademicYear.find(filter).sort({ start_date: -1 }).lean();
    res.json({ success: true, academic_years: years.map((y) => ({ ...y, id: y._id.toString() })) });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ListYears');
  }
});

router.post('/academic-years', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    if (!tenant.collegeId) return res.status(400).json({ detail: 'Institution required.' });
    const { name, start_date, end_date, status } = req.body || {};
    if (!name || !start_date || !end_date) return res.status(400).json({ detail: 'name, start_date, and end_date are required.' });
    const startDt = new Date(start_date);
    const endDt = new Date(end_date);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
      return res.status(400).json({ detail: 'end_date must be strictly after start_date.' });
    }
    const yr = await AcademicYear.create({
      college_id: tenant.collegeId,
      name: String(name).trim(),
      start_date: startDt,
      end_date: endDt,
      status: ['draft', 'scheduled'].includes(status) ? status : 'draft',
      created_by: req.userEmail,
    });
    await auditService.log('ACADEMIC_YEAR_CREATED', req.userEmail, req.userRole, { name: yr.name, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: yr._id.toString(), collegeId: tenant.collegeId });
    res.status(201).json({ success: true, academic_year: { ...yr.toObject(), id: yr._id.toString() } });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ detail: 'Academic year already exists in this institution.' });
    reportInternalError(res, err, 'AdminAcademics:CreateYear');
  }
});

router.post('/academic-years/:id/activate', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const yr = await AcademicYear.findById(req.params.id);
    if (!yr) return res.status(404).json({ detail: 'Academic year not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && yr.college_id.toString() !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    await AcademicYear.updateMany(
      { college_id: yr.college_id, _id: { $ne: yr._id }, status: 'active' },
      { $set: { status: 'closed', closed_at: new Date() } }
    );
    yr.status = 'active';
    yr.activated_at = new Date();
    await yr.save();
    await auditService.log('ACADEMIC_YEAR_ACTIVATED', req.userEmail, req.userRole, { name: yr.name, college_id: tenant.collegeId }, req.ip, { module: 'ACADEMIC', entityId: yr._id.toString(), collegeId: tenant.collegeId });
    res.json({ success: true, academic_year: { ...yr.toObject(), id: yr._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ActivateYear');
  }
});

router.post('/academic-years/:id/close', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const yr = await AcademicYear.findById(req.params.id);
    if (!yr) return res.status(404).json({ detail: 'Academic year not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && yr.college_id.toString() !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    yr.status = 'closed';
    yr.closed_at = new Date();
    await yr.save();
    res.json({ success: true, academic_year: { ...yr.toObject(), id: yr._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:CloseYear');
  }
});

router.post('/academic-years/:id/archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const yr = await AcademicYear.findById(req.params.id);
    if (!yr) return res.status(404).json({ detail: 'Academic year not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && yr.college_id.toString() !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    if (yr.status === 'active') return res.status(409).json({ detail: 'Close the active academic year before archiving.' });
    yr.status = 'archived';
    yr.archived_at = new Date();
    await yr.save();
    res.json({ success: true, academic_year: { ...yr.toObject(), id: yr._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:ArchiveYear');
  }
});

// ─── Holidays Delete / Update ─────────────────────────────────────────
router.delete('/holidays/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid holiday ID.' });
    const tenant = await resolveAdminTenant(req);
    const holiday = await Holiday.findById(id).lean();
    if (!holiday) return res.status(404).json({ detail: 'Holiday not found.' });
    if (!tenant.isSuperAdmin && holiday.college_id && tenant.collegeId && holiday.college_id !== tenant.collegeId) {
      return res.status(403).json({ detail: 'Forbidden.' });
    }
    await Holiday.findByIdAndDelete(id);
    cache.invalidate('t:');
    res.json({ success: true });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:DeleteHoliday');
  }
});

// ─── Timetable Operations (Cancel / Reschedule / Publish Drafts) ─────
router.post('/timetable/:id/cancel', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid slot ID.' });
    const tenant = await resolveAdminTenant(req);
    const slot = await Timetable.findById(id);
    if (!slot) return res.status(404).json({ detail: 'Timetable slot not found.' });
    if (!tenant.isSuperAdmin && slot.college_id && tenant.collegeId && slot.college_id !== tenant.collegeId) {
      return res.status(403).json({ detail: 'Forbidden.' });
    }
    slot.is_cancelled = Boolean(req.body?.is_cancelled !== false);
    slot.cancellation_reason = String(req.body?.reason || 'Cancelled by administration').slice(0, 300);
    if (typeof req.body?.substitute_faculty === 'string') slot.substitute_faculty = req.body.substitute_faculty.trim();
    if (typeof req.body?.rescheduled_to === 'string') slot.rescheduled_to = req.body.rescheduled_to.trim();
    slot.version = (slot.version || 1) + 1;
    await slot.save();
    cache.invalidate('t:');
    emitAdminDomainEvent(DOMAIN_EVENTS.TIMETABLE_UPDATED, {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: 'timetable',
      resourceId: id,
      summary: { action: slot.is_cancelled ? 'cancelled' : 'restored', subject: slot.subject },
      targetEmails: slot.teacher_email ? [slot.teacher_email] : [],
    });
    res.json({ success: true, slot: { ...slot.toObject(), id: slot._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:CancelSlot');
  }
});

router.post('/timetable/publish-drafts', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = { status: 'draft', ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) };
    const result = await Timetable.updateMany(filter, {
      $set: { status: 'published', published_at: new Date(), published_by: req.userEmail },
      $inc: { version: 1 },
    });
    cache.invalidate('t:');
    await auditService.log('TIMETABLE_PUBLISHED', req.userEmail, req.userRole, {
      published_count: result.modifiedCount,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ACADEMIC', collegeId: tenant.collegeId });
    emitAdminDomainEvent(DOMAIN_EVENTS.TIMETABLE_UPDATED, {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: 'timetable_batch',
      resourceId: null,
      summary: { action: 'published', count: result.modifiedCount },
      targetEmails: [],
    });
    res.json({ success: true, published_count: result.modifiedCount });
  } catch (err) {
    reportInternalError(res, err, 'AdminAcademics:PublishDrafts');
  }
});

router.use('/academics', require('./academics'));

module.exports = router;
