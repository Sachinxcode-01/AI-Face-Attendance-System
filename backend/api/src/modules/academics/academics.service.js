'use strict';

const mongoose = require('mongoose');
const Campus = require('../../models/Campus');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Curriculum = require('../../models/Curriculum');
const Subject = require('../../models/Subject');
const SubjectOffering = require('../../models/SubjectOffering');
const Section = require('../../models/Section');
const Classroom = require('../../models/Classroom');
const AcademicYear = require('../../models/AcademicYear');
const AcademicTerm = require('../../models/AcademicTerm');
const AcademicCohort = require('../../models/AcademicCohort');
const AcademicCalendarEvent = require('../../models/AcademicCalendarEvent');
const Holiday = require('../../models/Holiday');
const Timetable = require('../../models/Timetable');
const User = require('../../models/User');

const auditService = require('../../services/auditService');
const { DOMAIN_EVENTS } = require('../../events/eventBus');
const { emitAdminDomainEvent } = require('../admin/interconnection.service');
const cache = require('../../utils/cache');
const { inspectAcademicDependencies } = require('./academics.dependencies');
const { validateRelationshipRefs } = require('./academics.relationships');
const { runAcademicValidation } = require('./academics.validation');

function mapDoc(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return { ...obj, id: obj._id.toString() };
}

function escapeRx(val) {
  return String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function assertTenantOwnership(modelKey, doc, tenant) {
  if (!doc) return { status: 404, detail: `${modelKey} not found.` };
  if (tenant.isSuperAdmin) return null;
  const cid = tenant.collegeId;
  if (!cid) return { status: 403, detail: 'Forbidden.' };

  if (doc.college_id) {
    if (doc.college_id.toString() !== cid) return { status: 403, detail: 'Forbidden: Cross-institution access denied.' };
    return null;
  }
  if (modelKey === 'courses' || modelKey === 'programmes') {
    const dept = await Department.findById(doc.department_id, 'college_id').lean();
    if (!dept || dept.college_id.toString() !== cid) return { status: 403, detail: 'Forbidden.' };
    return null;
  }
  if (modelKey === 'sections') {
    const prog = await Course.findById(doc.course_id, 'department_id').lean();
    const dept = prog ? await Department.findById(prog.department_id, 'college_id').lean() : null;
    if (!dept || dept.college_id.toString() !== cid) return { status: 403, detail: 'Forbidden.' };
    return null;
  }
  return null;
}

async function getAcademicDashboard(tenant) {
  const collegeId = tenant?.collegeId;
  if (!collegeId) return { counts: {}, validation: { issues: [], summary: { total: 0, critical: 0, warning: 0 } } };

  const deptIds = await Department.find({ college_id: collegeId }).distinct('_id');
  const progIds = deptIds.length ? await Course.find({ department_id: { $in: deptIds } }).distinct('_id') : [];

  const [
    campuses,
    departments,
    programmes,
    publishedCurricula,
    subjects,
    offerings,
    sections,
    availableClassrooms,
    activeYears,
    activeTerms,
    cohorts,
    holidays,
    validation,
  ] = await Promise.all([
    Campus.countDocuments({ college_id: collegeId, status: 'active' }),
    Department.countDocuments({ college_id: collegeId, status: 'active' }),
    deptIds.length ? Course.countDocuments({ department_id: { $in: deptIds }, status: 'active' }) : 0,
    Curriculum.countDocuments({ college_id: collegeId, status: 'published' }),
    Subject.countDocuments({ college_id: collegeId, status: 'active' }),
    SubjectOffering.countDocuments({ college_id: collegeId, status: 'active' }),
    progIds.length ? Section.countDocuments({ course_id: { $in: progIds }, status: 'active' }) : 0,
    Classroom.countDocuments({ college_id: collegeId, availability: 'available' }),
    AcademicYear.countDocuments({ college_id: collegeId, status: 'active' }),
    AcademicTerm.countDocuments({ college_id: collegeId, status: 'active' }),
    AcademicCohort.countDocuments({ college_id: collegeId, status: 'active' }),
    Holiday.countDocuments({ college_id: collegeId.toString(), status: { $ne: 'archived' } }),
    runAcademicValidation(tenant),
  ]);

  return {
    success: true,
    counts: {
      active_campuses: campuses,
      active_departments: departments,
      active_programmes: programmes,
      published_curricula: publishedCurricula,
      active_subjects: subjects,
      active_offerings: offerings,
      active_sections: sections,
      available_classrooms: availableClassrooms,
      active_years: activeYears,
      active_terms: activeTerms,
      active_cohorts: cohorts,
      holidays,
      configuration_issues: validation.summary.total,
    },
    validation,
  };
}

// ─── Unified Resource Listing with Search, Multi-Filter & Pagination ───
async function listAcademicResource(resourceKey, tenant, query = {}) {
  const collegeId = tenant?.collegeId;
  if (!collegeId && !tenant.isSuperAdmin) return { success: true, total: 0, records: [] };

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 50));
  const skip = (page - 1) * limit;
  const rx = typeof query.q === 'string' && query.q.trim() ? new RegExp(escapeRx(query.q.trim()), 'i') : null;
  const statusVal = query.status && query.status !== 'all' ? String(query.status) : null;

  let Model;
  let filter = {};
  let populateFields = [];
  let sortSpec = { created_at: -1 };

  switch (resourceKey) {
    case 'campuses':
      Model = Campus;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (rx) filter.$or = [{ name: rx }, { code: rx }];
      sortSpec = { name: 1 };
      break;
    case 'departments':
      Model = Department;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (query.campus_id && mongoose.Types.ObjectId.isValid(query.campus_id)) filter.campus_id = query.campus_id;
      if (rx) filter.$or = [{ name: rx }, { code: rx }];
      sortSpec = { name: 1 };
      break;
    case 'programmes':
    case 'courses': {
      Model = Course;
      const dFilter = collegeId ? { college_id: collegeId } : {};
      if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) dFilter._id = query.department_id;
      const deptIds = await Department.find(dFilter).distinct('_id');
      filter = { department_id: { $in: deptIds } };
      if (statusVal) filter.status = statusVal;
      if (rx) filter.$or = [{ name: rx }, { code: rx }];
      populateFields = [['department_id', 'name code']];
      sortSpec = { code: 1 };
      break;
    }
    case 'curricula':
      Model = Curriculum;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
      if (rx) filter.$or = [{ name: rx }, { version_label: rx }];
      populateFields = [['programme_id', 'name code'], ['subjects.subject_id', 'name code credits']];
      break;
    case 'subjects':
      Model = Subject;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) filter.department_id = query.department_id;
      if (query.semester && query.semester !== 'all') filter.semester = Number(query.semester);
      if (rx) filter.$or = [{ name: rx }, { code: rx }];
      populateFields = [['department_id', 'name code'], ['course_id', 'name code']];
      sortSpec = { code: 1 };
      break;
    case 'offerings':
      Model = SubjectOffering;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (query.term_id && mongoose.Types.ObjectId.isValid(query.term_id)) filter.term_id = query.term_id;
      if (query.section_id && mongoose.Types.ObjectId.isValid(query.section_id)) filter.section_id = query.section_id;
      if (query.academic_year && query.academic_year !== 'all') filter.academic_year = String(query.academic_year);
      if (rx) filter.$or = [{ section_name: rx }, { teacher_email: rx }, { academic_year: rx }];
      populateFields = [['subject_id', 'name code'], ['programme_id', 'name code'], ['section_id', 'name code semester'], ['term_id', 'name term_number']];
      break;
    case 'sections': {
      Model = Section;
      const dFilter = collegeId ? { college_id: collegeId } : {};
      const dIds = await Department.find(dFilter).distinct('_id');
      const pFilter = { department_id: { $in: dIds } };
      if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) pFilter._id = query.programme_id;
      const pIds = await Course.find(pFilter).distinct('_id');
      filter = { course_id: { $in: pIds } };
      if (statusVal) filter.status = statusVal;
      if (query.academic_year && query.academic_year !== 'all') filter.academic_year = String(query.academic_year);
      if (query.semester && query.semester !== 'all') filter.semester = Number(query.semester);
      if (rx) filter.$or = [{ name: rx }, { code: rx }, { classroom: rx }];
      populateFields = [['course_id', 'name code'], ['campus_id', 'name code'], ['classroom_id', 'name room_number availability']];
      sortSpec = { semester: 1, name: 1 };
      break;
    }
    case 'classrooms':
      Model = Classroom;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.availability = statusVal;
      if (query.campus_id && mongoose.Types.ObjectId.isValid(query.campus_id)) filter.campus_id = query.campus_id;
      if (query.category && query.category !== 'all') filter.category = String(query.category);
      if (rx) filter.$or = [{ name: rx }, { room_number: rx }, { building: rx }];
      populateFields = [['campus_id', 'name code']];
      sortSpec = { room_number: 1 };
      break;
    case 'academic-years':
      Model = AcademicYear;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (rx) filter.name = rx;
      sortSpec = { start_date: -1 };
      break;
    case 'terms':
      Model = AcademicTerm;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (query.academic_year_id && mongoose.Types.ObjectId.isValid(query.academic_year_id)) filter.academic_year_id = query.academic_year_id;
      if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
      if (rx) filter.$or = [{ name: rx }, { academic_year: rx }];
      populateFields = [['programme_id', 'name code'], ['academic_year_id', 'name status']];
      sortSpec = { start_date: -1 };
      break;
    case 'cohorts':
      Model = AcademicCohort;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
      if (rx) filter.$or = [{ name: rx }, { code: rx }];
      populateFields = [['programme_id', 'name code'], ['curriculum_id', 'name version_label status']];
      sortSpec = { admission_year: -1 };
      break;
    case 'calendar':
      Model = AcademicCalendarEvent;
      filter = collegeId ? { college_id: collegeId } : {};
      if (statusVal) filter.status = statusVal;
      if (query.category && query.category !== 'all') filter.category = String(query.category);
      if (query.campus_id && mongoose.Types.ObjectId.isValid(query.campus_id)) filter.campus_id = query.campus_id;
      if (rx) filter.$or = [{ title: rx }, { description: rx }];
      populateFields = [['campus_id', 'name code'], ['department_id', 'name code'], ['programme_id', 'name code']];
      sortSpec = { start_date: 1 };
      break;
    default:
      return { status: 400, detail: `Unsupported academic resource "${resourceKey}"` };
  }

  let q = Model.find(filter).sort(sortSpec).skip(skip).limit(limit);
  for (const [path, sel] of populateFields) q = q.populate(path, sel);

  const [total, docs] = await Promise.all([Model.countDocuments(filter), q.lean()]);
  return {
    success: true,
    total,
    page,
    limit,
    records: docs.map(mapDoc),
  };
}

// ─── Unified Resource Detail (with Dept/Campus Analytics when applicable) ─
async function getAcademicDetail(resourceKey, id, tenant) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid ID.' } };
  const modelLookup = {
    campuses: Campus, departments: Department, programmes: Course, courses: Course,
    curricula: Curriculum, subjects: Subject, offerings: SubjectOffering,
    sections: Section, classrooms: Classroom, 'academic-years': AcademicYear,
    terms: AcademicTerm, cohorts: AcademicCohort, calendar: AcademicCalendarEvent,
  };
  const Model = modelLookup[resourceKey];
  if (!Model) return { status: 400, body: { detail: `Unsupported resource ${resourceKey}` } };
  const doc = await Model.findById(id).lean();
  const authErr = await assertTenantOwnership(resourceKey, doc, tenant);
  if (authErr) return { status: authErr.status, body: { detail: authErr.detail } };

  const deps = await inspectAcademicDependencies(
    resourceKey === 'programmes' ? 'course' : (resourceKey === 'offerings' ? 'subject_offering' : (resourceKey === 'terms' ? 'academic_term' : (resourceKey === 'academic-years' ? 'academic_year' : resourceKey.replace(/s$/, '')))),
    id,
    tenant
  ).catch(() => null);

  let metrics = null;
  if (resourceKey === 'departments' && doc) {
    const cid = tenant.collegeId;
    const [students, faculty, programmes, offerings] = await Promise.all([
      User.countDocuments({ college_id: cid, department: doc.name, role: 'student', account_status: 'active' }),
      User.countDocuments({ college_id: cid, department: doc.name, role: { $in: ['teacher', 'hod'] }, account_status: 'active' }),
      Course.countDocuments({ department_id: id, status: 'active' }),
      SubjectOffering.countDocuments({ college_id: cid, status: 'active' }),
    ]);
    metrics = { active_students: students, active_faculty: faculty, active_programmes: programmes, active_offerings: offerings };
  }

  return { status: 200, body: { success: true, record: mapDoc(doc), dependencies: deps, metrics } };
}

// ─── Unified Create with Relationship & Tenant Validation ─────────────
async function createAcademicResource(resourceKey, body, tenant, actorEmail, callerRole, ip = '0.0.0.0') {
  const collegeId = tenant?.collegeId;
  if (!collegeId) return { status: 400, body: { detail: 'Institution required.' } };

  const relCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: body.programme_id || body.course_id,
    curriculum_id: body.curriculum_id,
    subject_id: body.subject_id,
    section_id: body.section_id,
    classroom_id: body.classroom_id,
    academic_year_id: body.academic_year_id,
    term_id: body.term_id,
    cohort_id: body.cohort_id,
    teacher_email: body.teacher_email || body.hod_email || body.coordinator_email,
  });
  if (!relCheck.ok) return { status: relCheck.status, body: { detail: relCheck.detail } };

  try {
    let created;
    let eventName = null;
    switch (resourceKey) {
      case 'campuses':
        if (!body.name || !body.code) return { status: 400, body: { detail: 'name and code are required.' } };
        created = await Campus.create({
          college_id: collegeId,
          name: String(body.name).trim(),
          code: String(body.code).trim().toUpperCase(),
          address: String(body.address || '').trim(),
          contact_email: String(body.contact_email || '').trim(),
          contact_phone: String(body.contact_phone || '').trim(),
          coordinator_email: body.coordinator_email ? String(body.coordinator_email).trim().toLowerCase() : null,
          timezone: String(body.timezone || 'Asia/Kolkata').trim(),
          facilities: Array.isArray(body.facilities) ? body.facilities.map(String) : [],
        });
        eventName = DOMAIN_EVENTS.CAMPUS_UPDATED;
        break;
      case 'departments':
        if (!body.name || !body.code) return { status: 400, body: { detail: 'name and code are required.' } };
        created = await Department.create({
          college_id: collegeId,
          name: String(body.name).trim(),
          code: String(body.code).trim().toUpperCase(),
          hod_email: body.hod_email ? String(body.hod_email).trim().toLowerCase() : null,
          campus: String(body.campus || 'Main Campus').trim(),
          campus_id: body.campus_id || null,
          description: String(body.description || '').trim(),
          effective_date: body.effective_date ? new Date(body.effective_date) : new Date(),
        });
        eventName = DOMAIN_EVENTS.DEPARTMENT_CREATED;
        break;
      case 'programmes':
      case 'courses':
        if (!body.department_id || !body.name || !body.code) return { status: 400, body: { detail: 'department_id, name, and code required.' } };
        created = await Course.create({
          department_id: body.department_id,
          name: String(body.name).trim(),
          code: String(body.code).trim().toUpperCase(),
          credits: Number(body.credits) || 3,
          duration_years: Number(body.duration_years) || 4,
          total_semesters: Number(body.total_semesters) || 8,
          qualification_type: String(body.qualification_type || 'Undergraduate').trim(),
          curriculum_version: String(body.curriculum_version || '2026').trim(),
          applicable_campuses: Array.isArray(body.applicable_campuses) ? body.applicable_campuses.map(String) : ['Main Campus'],
        });
        eventName = DOMAIN_EVENTS.PROGRAMME_UPDATED;
        break;
      case 'curricula':
        if (!body.programme_id || !body.name || !body.version_label) return { status: 400, body: { detail: 'programme_id, name, and version_label required.' } };
        created = await Curriculum.create({
          college_id: collegeId,
          programme_id: body.programme_id,
          name: String(body.name).trim(),
          version_label: String(body.version_label).trim(),
          effective_academic_year: String(body.effective_academic_year || '2026-2027').trim(),
          regulations: String(body.regulations || '').trim(),
          min_credits: Number(body.min_credits) || 160,
          subjects: Array.isArray(body.subjects) ? body.subjects : [],
          status: 'draft',
          created_by: actorEmail,
        });
        break;
      case 'subjects':
        if (!body.department_id || !body.name || !body.code) return { status: 400, body: { detail: 'department_id, name, and code required.' } };
        created = await Subject.create({
          college_id: collegeId,
          department_id: body.department_id,
          course_id: body.course_id || body.programme_id || null,
          name: String(body.name).trim(),
          code: String(body.code).trim().toUpperCase(),
          description: String(body.description || '').trim(),
          semester: Number(body.semester) || 1,
          category: String(body.category || 'core').trim(),
          delivery_mode: body.delivery_mode || 'theory',
          theory_hours: Number(body.theory_hours) || 3,
          practical_hours: Number(body.practical_hours) || 0,
          credits: Number(body.credits) || 3,
          applicable_programmes: Array.isArray(body.applicable_programmes) ? body.applicable_programmes : [],
          attendance_threshold: body.attendance_threshold !== undefined && body.attendance_threshold !== '' ? Number(body.attendance_threshold) : null,
        });
        eventName = DOMAIN_EVENTS.SUBJECT_UPDATED;
        break;
      case 'offerings':
        if (!body.subject_id) return { status: 400, body: { detail: 'subject_id is required.' } };
        created = await SubjectOffering.create({
          college_id: collegeId,
          subject_id: body.subject_id,
          programme_id: body.programme_id || body.course_id || null,
          academic_year_id: body.academic_year_id || null,
          term_id: body.term_id || null,
          section_id: body.section_id || null,
          cohort_id: body.cohort_id || null,
          curriculum_id: body.curriculum_id || null,
          academic_year: String(body.academic_year || '2026-2027').trim(),
          semester: Number(body.semester) || 1,
          section_name: String(body.section_name || '').trim(),
          teacher_email: body.teacher_email ? String(body.teacher_email).trim().toLowerCase() : null,
          attendance_threshold: body.attendance_threshold !== undefined && body.attendance_threshold !== '' ? Number(body.attendance_threshold) : null,
          status: ['draft', 'active'].includes(body.status) ? body.status : 'active',
        });
        eventName = DOMAIN_EVENTS.SUBJECT_OFFERING_CREATED;
        break;
      case 'sections':
        if (!body.course_id && !body.programme_id) return { status: 400, body: { detail: 'course_id/programme_id is required.' } };
        if (!body.name || !body.semester || !body.academic_year) return { status: 400, body: { detail: 'name, semester, and academic_year are required.' } };
        created = await Section.create({
          course_id: body.course_id || body.programme_id,
          name: String(body.name).trim(),
          code: String(body.code || '').trim().toUpperCase(),
          semester: Number(body.semester),
          academic_year: String(body.academic_year).trim(),
          campus_id: body.campus_id || null,
          classroom_id: body.classroom_id || null,
          cohort_id: body.cohort_id || null,
          term_id: body.term_id || null,
          coordinator_email: body.coordinator_email ? String(body.coordinator_email).trim().toLowerCase() : null,
          classroom: String(body.classroom || '').trim(),
          capacity: Number(body.capacity) || 60,
        });
        eventName = DOMAIN_EVENTS.SECTION_UPDATED;
        break;
      case 'classrooms':
        if (!body.name || !body.room_number) return { status: 400, body: { detail: 'name and room_number are required.' } };
        created = await Classroom.create({
          college_id: collegeId,
          campus_id: body.campus_id || null,
          name: String(body.name).trim(),
          room_number: String(body.room_number).trim().toUpperCase(),
          building: String(body.building || 'Main Block').trim(),
          category: body.category || 'classroom',
          capacity: Number(body.capacity) || 60,
          equipment: Array.isArray(body.equipment) ? body.equipment.map(String) : [],
          accessible: body.accessible !== false,
          availability: body.availability || 'available',
        });
        eventName = DOMAIN_EVENTS.CLASSROOM_AVAILABILITY_CHANGED;
        break;
      case 'academic-years': {
        if (!body.name || !body.start_date || !body.end_date) return { status: 400, body: { detail: 'name, start_date, and end_date required.' } };
        const sDt = new Date(body.start_date);
        const eDt = new Date(body.end_date);
        if (Number.isNaN(sDt.getTime()) || Number.isNaN(eDt.getTime()) || eDt <= sDt) {
          return { status: 400, body: { detail: 'end_date must be strictly after start_date.' } };
        }
        created = await AcademicYear.create({
          college_id: collegeId,
          name: String(body.name).trim(),
          start_date: sDt,
          end_date: eDt,
          status: ['draft', 'scheduled'].includes(body.status) ? body.status : 'draft',
          created_by: actorEmail,
        });
        break;
      }
      case 'terms': {
        if (!body.name || !body.academic_year || !body.start_date || !body.end_date) {
          return { status: 400, body: { detail: 'name, academic_year, start_date, and end_date required.' } };
        }
        const sDt = new Date(body.start_date);
        const eDt = new Date(body.end_date);
        if (Number.isNaN(sDt.getTime()) || Number.isNaN(eDt.getTime()) || eDt <= sDt) {
          return { status: 400, body: { detail: 'Term end_date must be after start_date.' } };
        }
        created = await AcademicTerm.create({
          college_id: collegeId,
          academic_year_id: body.academic_year_id || null,
          programme_id: body.programme_id || null,
          curriculum_id: body.curriculum_id || null,
          name: String(body.name).trim(),
          term_number: Number(body.term_number) || 1,
          term_type: body.term_type || 'semester',
          academic_year: String(body.academic_year).trim(),
          start_date: sDt,
          end_date: eDt,
          status: body.status === 'active' ? 'active' : 'draft',
          activated_at: body.status === 'active' ? new Date() : null,
          created_by: actorEmail,
        });
        if (created.status === 'active') eventName = DOMAIN_EVENTS.ACADEMIC_TERM_ACTIVATED;
        break;
      }
      case 'cohorts': {
        if (!body.programme_id || !body.name || !body.code || !body.admission_year || !body.expected_completion_year) {
          return { status: 400, body: { detail: 'programme_id, name, code, admission_year, and expected_completion_year required.' } };
        }
        created = await AcademicCohort.create({
          college_id: collegeId,
          programme_id: body.programme_id,
          curriculum_id: body.curriculum_id || null,
          term_id: body.term_id || null,
          name: String(body.name).trim(),
          code: String(body.code).trim().toUpperCase(),
          admission_year: Number(body.admission_year),
          expected_completion_year: Number(body.expected_completion_year),
          current_semester: Number(body.current_semester) || 1,
        });
        break;
      }
      case 'calendar': {
        if (!body.title || !body.start_date) return { status: 400, body: { detail: 'title and start_date required.' } };
        const sDt = new Date(body.start_date);
        const eDt = new Date(body.end_date || body.start_date);
        if (Number.isNaN(sDt.getTime()) || Number.isNaN(eDt.getTime()) || eDt < sDt) {
          return { status: 400, body: { detail: 'Invalid event date range.' } };
        }
        created = await AcademicCalendarEvent.create({
          college_id: collegeId,
          campus_id: body.campus_id || null,
          department_id: body.department_id || null,
          programme_id: body.programme_id || null,
          title: String(body.title).trim(),
          category: body.category || 'institutional_event',
          description: String(body.description || '').trim(),
          start_date: sDt,
          end_date: eDt,
          timezone: String(body.timezone || 'Asia/Kolkata').trim(),
          is_recurring: Boolean(body.is_recurring),
          affects_attendance: Boolean(body.affects_attendance),
          status: body.status === 'published' ? 'published' : 'draft',
          published_at: body.status === 'published' ? new Date() : null,
          published_by: body.status === 'published' ? actorEmail : null,
        });
        if (created.status === 'published') eventName = DOMAIN_EVENTS.CALENDAR_PUBLISHED;
        break;
      }
      default:
        return { status: 400, body: { detail: `Unsupported academic resource "${resourceKey}"` } };
    }

    cache.invalidate('t:');
    const mapped = mapDoc(created);
    await auditService.log(`ACADEMIC_${resourceKey.toUpperCase()}_CREATED`, actorEmail, callerRole, {
      resource_id: mapped.id,
      name: mapped.name || mapped.title || mapped.code,
      college_id: collegeId,
    }, ip, { module: 'ACADEMIC', entityId: mapped.id, collegeId });

    if (eventName) {
      emitAdminDomainEvent(eventName, {
        collegeId,
        actorEmail,
        resourceType: resourceKey,
        resourceId: mapped.id,
        summary: { action: 'created', name: mapped.name || mapped.title },
        targetEmails: mapped.teacher_email ? [mapped.teacher_email] : [],
      });
    }

    return { status: 201, body: { success: true, record: mapped } };
  } catch (err) {
    if (err.code === 11000) return { status: 409, body: { detail: 'Duplicate academic identifier/code exists within scope.' } };
    throw err;
  }
}

// ─── Unified Update with Optimistic Concurrency & Immutable Publish Guard ─
async function updateAcademicResource(resourceKey, id, body, tenant, actorEmail, callerRole, ip = '0.0.0.0') {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid ID.' } };
  const modelMap = {
    campuses: Campus, departments: Department, programmes: Course, courses: Course,
    curricula: Curriculum, subjects: Subject, offerings: SubjectOffering,
    sections: Section, classrooms: Classroom, 'academic-years': AcademicYear,
    terms: AcademicTerm, cohorts: AcademicCohort, calendar: AcademicCalendarEvent,
  };
  const Model = modelMap[resourceKey];
  if (!Model) return { status: 400, body: { detail: `Unsupported resource ${resourceKey}` } };

  const doc = await Model.findById(id);
  const authErr = await assertTenantOwnership(resourceKey, doc, tenant);
  if (authErr) return { status: authErr.status, body: { detail: authErr.detail } };

  if (body.if_version !== undefined && doc.version !== undefined && Number(body.if_version) !== Number(doc.version)) {
    return { status: 409, body: { detail: 'Academic record modified by another admin. Refresh and retry.', current_version: doc.version } };
  }

  if (resourceKey === 'curricula' && doc.status === 'published') {
    return { status: 409, body: { detail: 'Published curricula are immutable. Duplicate as a new draft version to modify.' } };
  }

  const relCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: body.programme_id || body.course_id,
    curriculum_id: body.curriculum_id,
    subject_id: body.subject_id,
    section_id: body.section_id,
    classroom_id: body.classroom_id,
    teacher_email: body.teacher_email || body.hod_email || body.coordinator_email,
  });
  if (!relCheck.ok) return { status: relCheck.status, body: { detail: relCheck.detail } };

  const blockedFields = new Set(['_id', 'college_id', 'status', 'availability', 'archived_at', 'published_at', 'closed_at', 'version']);
  for (const [k, v] of Object.entries(body || {})) {
    if (blockedFields.has(k) || k === 'if_version' || v === undefined) continue;
    doc[k] = v;
  }
  doc.version = (doc.version || 1) + 1;
  try {
    await doc.save();
  } catch (err) {
    if (err.code === 11000) return { status: 409, body: { detail: 'Duplicate identifier conflict.' } };
    throw err;
  }

  cache.invalidate('t:');
  await auditService.log(`ACADEMIC_${resourceKey.toUpperCase()}_UPDATED`, actorEmail, callerRole, {
    resource_id: id,
    college_id: tenant.collegeId,
  }, ip, { module: 'ACADEMIC', entityId: id, collegeId: tenant.collegeId });

  return { status: 200, body: { success: true, record: mapDoc(doc) } };
}

// ─── Unified Lifecycle Engine (activate, deactivate, archive, restore, publish, close, duplicate) ─
async function transitionAcademicResource(resourceKey, id, action, body, tenant, actorEmail, callerRole, ip = '0.0.0.0') {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid ID.' } };
  const modelMap = {
    campuses: Campus, departments: Department, programmes: Course, courses: Course,
    curricula: Curriculum, subjects: Subject, offerings: SubjectOffering,
    sections: Section, classrooms: Classroom, 'academic-years': AcademicYear,
    terms: AcademicTerm, cohorts: AcademicCohort, calendar: AcademicCalendarEvent,
  };
  const Model = modelMap[resourceKey];
  if (!Model) return { status: 400, body: { detail: `Unsupported resource ${resourceKey}` } };

  const doc = await Model.findById(id);
  const authErr = await assertTenantOwnership(resourceKey, doc, tenant);
  if (authErr) return { status: authErr.status, body: { detail: authErr.detail } };

  const depTypeMap = {
    campuses: 'campus', departments: 'department', programmes: 'course', courses: 'course',
    curricula: 'curriculum', subjects: 'subject', offerings: 'subject_offering',
    sections: 'section', classrooms: 'classroom', 'academic-years': 'academic_year',
    terms: 'academic_term', cohorts: 'cohort', calendar: 'calendar_event',
  };
  const depType = depTypeMap[resourceKey];
  const act = String(action || '').toLowerCase();

  if (act === 'duplicate' && resourceKey === 'curricula') {
    const draftCopy = await Curriculum.create({
      college_id: doc.college_id,
      programme_id: doc.programme_id,
      name: `${doc.name} (Draft Copy)`,
      version_label: body?.version_label || `${doc.version_label}-copy-${Date.now().toString().slice(-4)}`,
      effective_academic_year: body?.effective_academic_year || doc.effective_academic_year,
      regulations: doc.regulations,
      min_credits: doc.min_credits,
      subjects: doc.subjects,
      status: 'draft',
      created_by: actorEmail,
    });
    return { status: 201, body: { success: true, record: mapDoc(draftCopy) } };
  }

  if (act === 'archive' || act === 'deactivate') {
    const deps = await inspectAcademicDependencies(depType, id, tenant);
    if ((resourceKey === 'campuses' || resourceKey === 'departments') && deps.found && !deps.safeToArchive) {
      return { status: 409, body: { detail: `Cannot ${act} with active dependencies: ${deps.blockingReasons.join(', ')}`, dependencies: deps.summary } };
    }
    if (resourceKey === 'classrooms') {
      doc.availability = act === 'archive' ? 'archived' : 'inactive';
      if (act === 'archive') doc.archived_at = new Date();
    } else {
      doc.status = act === 'archive' ? 'archived' : 'inactive';
      if (act === 'archive') doc.archived_at = new Date();
    }
  } else if (act === 'restore' || act === 'activate') {
    if (resourceKey === 'classrooms') {
      doc.availability = 'available';
      doc.archived_at = null;
    } else if (resourceKey === 'academic-years') {
      await AcademicYear.updateMany({ college_id: doc.college_id, _id: { $ne: doc._id }, status: 'active' }, { $set: { status: 'closed', closed_at: new Date() } });
      doc.status = 'active';
      doc.activated_at = new Date();
    } else {
      doc.status = 'active';
      doc.archived_at = null;
      if (resourceKey === 'terms') doc.activated_at = new Date();
    }
  } else if (act === 'publish') {
    if (resourceKey === 'curricula') {
      if (!doc.subjects || doc.subjects.length === 0) {
        return { status: 400, body: { detail: 'Cannot publish an empty curriculum without subjects.' } };
      }
      doc.status = 'published';
      doc.published_at = new Date();
      doc.published_by = actorEmail;
    } else if (resourceKey === 'calendar') {
      doc.status = 'published';
      doc.published_at = new Date();
      doc.published_by = actorEmail;
      if (doc.category === 'holiday') {
        await Holiday.findOneAndUpdate(
          { college_id: tenant.collegeId, title: doc.title, date: doc.start_date },
          { $set: { college_id: tenant.collegeId, title: doc.title, date: doc.start_date, status: 'published', affects_attendance: true } },
          { upsert: true, returnDocument: 'after' }
        );
      }
    } else {
      return { status: 400, body: { detail: `Publish action not applicable to ${resourceKey}` } };
    }
  } else if (act === 'close') {
    if (resourceKey === 'terms') {
      const deps = await inspectAcademicDependencies('academic_term', id, tenant);
      if (!deps.safeToClose && !body?.force_confirm) {
        return {
          status: 409,
          body: {
            detail: `Cannot close academic term with pending items: ${deps.blockingReasons.join(', ')}`,
            dependencies: deps.summary,
          },
        };
      }
      doc.status = 'closed';
      doc.closed_at = new Date();
    } else if (['offerings', 'academic-years', 'cohorts'].includes(resourceKey)) {
      doc.status = 'closed';
      doc.closed_at = new Date();
    } else {
      return { status: 400, body: { detail: `Close action not applicable to ${resourceKey}` } };
    }
  } else if (act === 'maintenance' && resourceKey === 'classrooms') {
    doc.availability = 'under_maintenance';
  } else if (act === 'available' && resourceKey === 'classrooms') {
    doc.availability = 'available';
  } else {
    return { status: 400, body: { detail: `Unsupported lifecycle action "${act}"` } };
  }

  doc.version = (doc.version || 1) + 1;
  await doc.save();
  cache.invalidate('t:');

  await auditService.log(`ACADEMIC_${resourceKey.toUpperCase()}_${act.toUpperCase()}`, actorEmail, callerRole, {
    resource_id: id,
    action: act,
    college_id: tenant.collegeId,
  }, ip, { module: 'ACADEMIC', entityId: id, collegeId: tenant.collegeId });

  const eventByKey = {
    campuses: act === 'archive' ? DOMAIN_EVENTS.CAMPUS_ARCHIVED : DOMAIN_EVENTS.CAMPUS_UPDATED,
    departments: act === 'archive' ? DOMAIN_EVENTS.DEPARTMENT_ARCHIVED : DOMAIN_EVENTS.DEPARTMENT_UPDATED,
    curricula: DOMAIN_EVENTS.CURRICULUM_PUBLISHED,
    subjects: act === 'archive' ? DOMAIN_EVENTS.SUBJECT_ARCHIVED : DOMAIN_EVENTS.SUBJECT_UPDATED,
    offerings: DOMAIN_EVENTS.SUBJECT_OFFERING_CLOSED,
    classrooms: DOMAIN_EVENTS.CLASSROOM_AVAILABILITY_CHANGED,
    terms: act === 'close' ? DOMAIN_EVENTS.ACADEMIC_TERM_CLOSED : DOMAIN_EVENTS.ACADEMIC_TERM_ACTIVATED,
    calendar: DOMAIN_EVENTS.CALENDAR_PUBLISHED,
  };
  if (eventByKey[resourceKey]) {
    emitAdminDomainEvent(eventByKey[resourceKey], {
      collegeId: tenant.collegeId,
      actorEmail,
      resourceType: resourceKey,
      resourceId: id,
      summary: { action: act },
      targetEmails: doc.teacher_email ? [doc.teacher_email] : [],
    });
  }

  return { status: 200, body: { success: true, record: mapDoc(doc) } };
}

async function deleteAcademicResource(resourceKey, id, tenant, actorEmail, callerRole, ip = '0.0.0.0') {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid ID.' } };
  const depTypeMap = {
    campuses: 'campus', departments: 'department', programmes: 'course', courses: 'course',
    curricula: 'curriculum', subjects: 'subject', offerings: 'subject_offering',
    sections: 'section', classrooms: 'classroom', 'academic-years': 'academic_year',
    terms: 'academic_term', cohorts: 'cohort', calendar: 'calendar_event',
  };
  const modelMap = {
    campuses: Campus, departments: Department, programmes: Course, courses: Course,
    curricula: Curriculum, subjects: Subject, offerings: SubjectOffering,
    sections: Section, classrooms: Classroom, 'academic-years': AcademicYear,
    terms: AcademicTerm, cohorts: AcademicCohort, calendar: AcademicCalendarEvent,
  };
  const depType = depTypeMap[resourceKey];
  const Model = modelMap[resourceKey];
  if (!Model || !depType) return { status: 400, body: { detail: 'Unsupported resource type.' } };

  const deps = await inspectAcademicDependencies(depType, id, tenant);
  if (!deps.found) return { status: 404, body: { detail: 'Resource not found.' } };
  if (deps.forbidden) return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };
  if (!deps.safeToDelete) {
    return {
      status: 409,
      body: { detail: `Cannot delete ${resourceKey}: ${deps.blockingReasons.join(', ')}. Archive instead.`, dependencies: deps.summary },
    };
  }

  await Model.findByIdAndDelete(id);
  cache.invalidate('t:');
  await auditService.log(`ACADEMIC_${resourceKey.toUpperCase()}_DELETED`, actorEmail, callerRole, {
    resource_id: id,
    college_id: tenant.collegeId,
  }, ip, { module: 'ACADEMIC', entityId: id, collegeId: tenant.collegeId });

  return { status: 200, body: { success: true, deleted_id: id } };
}

async function bulkAcademicAction(resourceKey, ids, action, tenant, actorEmail, callerRole, ip = '0.0.0.0') {
  if (!Array.isArray(ids) || ids.length === 0) return { status: 400, body: { detail: 'ids array is required.' } };
  const outcomes = [];
  for (const id of ids) {
    const res = action === 'delete'
      ? await deleteAcademicResource(resourceKey, id, tenant, actorEmail, callerRole, ip)
      : await transitionAcademicResource(resourceKey, id, action, {}, tenant, actorEmail, callerRole, ip);
    outcomes.push({ id, ok: res.status === 200, status: res.status, detail: res.body?.detail });
  }
  const succeeded = outcomes.filter((o) => o.ok).length;
  return {
    status: 200,
    body: {
      success: succeeded === outcomes.length,
      partial_success: succeeded > 0 && succeeded < outcomes.length,
      processed_count: succeeded,
      failed_count: outcomes.length - succeeded,
      outcomes,
    },
  };
}

module.exports = {
  getAcademicDashboard,
  listAcademicResource,
  getAcademicDetail,
  createAcademicResource,
  updateAcademicResource,
  transitionAcademicResource,
  deleteAcademicResource,
  bulkAcademicAction,
};
