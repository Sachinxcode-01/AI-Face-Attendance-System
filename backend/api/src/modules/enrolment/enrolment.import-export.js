'use strict';

const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Curriculum = require('../../models/Curriculum');
const AcademicTerm = require('../../models/AcademicTerm');
const AcademicCohort = require('../../models/AcademicCohort');
const Section = require('../../models/Section');
const User = require('../../models/User');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const {
  resolveCollegeContext,
  csvCell,
  logEnrolmentAuditAndEvent,
} = require('./enrolment.helpers');
const { createEnrolment, enrichEnrolments } = require('./enrolment.lifecycle');

function getTemplateCsv() {
  return {
    filename: 'smartface_enrolment_import_template.csv',
    headers: ['student_identifier', 'admission_number', 'registration_number', 'programme_code', 'curriculum_version', 'academic_year', 'academic_term', 'cohort_code', 'section_code', 'effective_date'],
    content: 'student_identifier,admission_number,registration_number,programme_code,curriculum_version,academic_year,academic_term,cohort_code,section_code,effective_date\nstudent1@campus.edu,ADM-2026-001,CS26001,CSE,R26,2026-2027,1,CSE2026,A,2026-08-01\n',
  };
}

async function resolveImportRows(ctx, rows = []) {
  const [depts, progs, curricula, terms, cohorts, sections] = await Promise.all([
    Department.find({ college_id: ctx.collegeId, status: { $ne: 'archived' } }, '_id name code').lean(),
    Course.find({ status: { $ne: 'archived' } }, '_id department_id name code').lean(),
    Curriculum.find({ college_id: ctx.collegeId, status: { $ne: 'archived' } }, '_id programme_id version_label').lean(),
    AcademicTerm.find({ college_id: ctx.collegeId, status: { $ne: 'archived' } }, '_id name term_number academic_year').lean(),
    AcademicCohort.find({ college_id: ctx.collegeId, status: { $ne: 'archived' } }, '_id programme_id code').lean(),
    Section.find({ status: 'active' }, '_id course_id name semester academic_year').lean(),
  ]);

  const deptSet = new Set(depts.map((d) => d._id.toString()));
  const scopedProgs = progs.filter((p) => deptSet.has(p.department_id.toString()));
  const progByCode = new Map(scopedProgs.map((p) => [String(p.code).toUpperCase(), p]));

  const valid = [];
  const errors = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const rowNum = i + 1;
    const stuIdent = String(r.student_identifier || r.email || '').trim().toLowerCase();
    const progCode = String(r.programme_code || '').trim().toUpperCase();
    if (!stuIdent || !progCode) {
      errors.push({ row: rowNum, student_identifier: stuIdent, reason: 'student_identifier and programme_code are required.' });
      continue;
    }

    const stu = await User.findOne({
      college_id: ctx.collegeIdStr,
      role: 'student',
      $or: [{ email: stuIdent }, { student_id: stuIdent.toUpperCase() }, { usn: stuIdent.toUpperCase() }],
    }).lean();
    if (!stu) {
      errors.push({ row: rowNum, student_identifier: stuIdent, reason: 'Student identity not found in this institution.' });
      continue;
    }

    const prog = progByCode.get(progCode);
    if (!prog) {
      errors.push({ row: rowNum, student_identifier: stuIdent, reason: `Unknown active programme_code "${progCode}".` });
      continue;
    }

    const cur = r.curriculum_version
      ? curricula.find((c) => c.programme_id.toString() === prog._id.toString() && c.version_label.toUpperCase() === String(r.curriculum_version).trim().toUpperCase())
      : null;
    if (r.curriculum_version && !cur) {
      errors.push({ row: rowNum, student_identifier: stuIdent, reason: `Curriculum version "${r.curriculum_version}" not found for ${progCode}.` });
      continue;
    }

    const cohort = r.cohort_code
      ? cohorts.find((c) => c.code.toUpperCase() === String(r.cohort_code).trim().toUpperCase())
      : null;
    if (r.cohort_code && !cohort) {
      errors.push({ row: rowNum, student_identifier: stuIdent, reason: `Cohort "${r.cohort_code}" not found.` });
      continue;
    }

    const termNum = Number(r.academic_term) || 1;
    const term = terms.find((t) => t.term_number === termNum && (!r.academic_year || t.academic_year === r.academic_year)) || null;
    const sec = r.section_code
      ? sections.find((s) => s.course_id.toString() === prog._id.toString() && s.name.toUpperCase() === String(r.section_code).trim().toUpperCase() && Number(s.semester) === termNum)
      : null;
    if (r.section_code && !sec) {
      errors.push({ row: rowNum, student_identifier: stuIdent, reason: `Section "${r.section_code}" (Sem ${termNum}) not found for ${progCode}.` });
      continue;
    }

    valid.push({
      row: rowNum,
      student_user_id: stu._id.toString(),
      student_email: stu.email,
      department_id: prog.department_id.toString(),
      programme_id: prog._id.toString(),
      curriculum_id: cur?._id?.toString() || null,
      cohort_id: cohort?._id?.toString() || null,
      term_id: term?._id?.toString() || null,
      section_id: sec?._id?.toString() || null,
      semester_number: termNum,
      academic_year: String(r.academic_year || stu.academic_year || '2026-2027').trim(),
      start_date: r.effective_date || undefined,
      activate: true,
    });
  }

  return { valid, errors };
}

async function previewEnrolmentImport(tenant, rows = []) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!Array.isArray(rows) || rows.length === 0) return { status: 400, body: { detail: 'rows array is required.' } };
  const { valid, errors } = await resolveImportRows(ctx, rows.slice(0, 200));
  return {
    status: 200,
    body: {
      success: true,
      total: rows.length,
      valid_count: valid.length,
      error_count: errors.length,
      valid_rows: valid,
      errors,
    },
  };
}

async function confirmEnrolmentImport(tenant, rows = [], actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!Array.isArray(rows) || rows.length === 0) return { status: 400, body: { detail: 'rows array is required.' } };

  const { valid, errors } = await resolveImportRows(ctx, rows.slice(0, 200));
  const created = [];
  const commitErrors = [...errors];

  for (const item of valid) {
    const out = await createEnrolment(tenant, item, actor);
    if (out.status < 300) created.push(out.body.enrolment);
    else commitErrors.push({ row: item.row, student_identifier: item.student_email, reason: out.body.detail });
  }

  await logEnrolmentAuditAndEvent({
    action: 'ENROLMENTS_BULK_IMPORTED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    details: { created_count: created.length, error_count: commitErrors.length },
  });

  return {
    status: 200,
    body: {
      success: commitErrors.length === 0,
      created_count: created.length,
      error_count: commitErrors.length,
      created,
      errors: commitErrors,
    },
  };
}

async function exportEnrolmentsCsv(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  const docs = await AcademicEnrolment.find(filter).sort({ created_at: -1 }).lean();
  const rows = await enrichEnrolments(docs);
  const headers = ['Student Name', 'Email', 'Roll No', 'Department', 'Programme', 'Semester', 'Section', 'Academic Year', 'Type', 'Status', 'Start Date'];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([
      r.student_name || '',
      r.student_email,
      r.roll_number || '',
      r.department_name || '',
      r.programme_name || '',
      r.semester_number,
      r.section_name || '',
      r.academic_year || '',
      r.enrolment_type || 'initial',
      r.status,
      r.start_date ? new Date(r.start_date).toISOString().slice(0, 10) : '',
    ].map(csvCell).join(','));
  }
  return { status: 200, csv: lines.join('\n') };
}

module.exports = {
  getTemplateCsv,
  previewEnrolmentImport,
  confirmEnrolmentImport,
  exportEnrolmentsCsv,
};
