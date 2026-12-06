'use strict';

const Campus = require('../../models/Campus');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Subject = require('../../models/Subject');
const Classroom = require('../../models/Classroom');
const Section = require('../../models/Section');
const SubjectOffering = require('../../models/SubjectOffering');
const AcademicCalendarEvent = require('../../models/AcademicCalendarEvent');
const auditService = require('../../services/auditService');
const { parseDelimitedText } = require('../users/user.import.service');
const { csvCell } = require('../users/user.export.service');

const TEMPLATES = Object.freeze({
  departments: {
    filename: 'departments_import_template.csv',
    content: 'name,code,hod_email,campus,description\nComputer Science and Engineering,CSE,hod.cse@college.edu,Main Campus,Core computing programmes\n',
  },
  programmes: {
    filename: 'programmes_import_template.csv',
    content: 'department_code,name,code,qualification_type,duration_years,total_semesters,curriculum_version\nCSE,B.E. Computer Science and Engineering,BECSE,Undergraduate,4,8,2026\n',
  },
  subjects: {
    filename: 'subjects_import_template.csv',
    content: 'department_code,name,code,semester,category,delivery_mode,credits,theory_hours,practical_hours\nCSE,Data Structures,CS301,3,core,theory,4,4,0\n',
  },
  classrooms: {
    filename: 'classrooms_import_template.csv',
    content: 'name,room_number,building,category,capacity\nLecture Hall 201,LH-201,Academic Block A,classroom,70\n',
  },
  sections: {
    filename: 'sections_import_template.csv',
    content: 'programme_code,name,code,semester,academic_year,classroom,capacity\nBECSE,A,CSE-A,3,2026-2027,LH-201,60\n',
  },
  offerings: {
    filename: 'subject_offerings_import_template.csv',
    content: 'subject_code,academic_year,semester,section_name,teacher_email\nCS301,2026-2027,3,A,faculty@college.edu\n',
  },
  calendar: {
    filename: 'calendar_events_import_template.csv',
    content: 'title,category,start_date,end_date,affects_attendance\nOdd Semester Opening,semester_opening,2026-08-01,2026-08-01,false\n',
  },
});

function sanitizeCell(val) {
  if (val === null || val === undefined) return '';
  let s = String(val).trim();
  if (/^[=+\-@\t\r]/.test(s)) s = s.replace(/^[=+\-@\t\r]+/, '').trim();
  return s;
}

function getAcademicImportTemplate(type = 'departments') {
  const key = String(type || 'departments').toLowerCase();
  return TEMPLATES[key] || TEMPLATES.departments;
}

async function previewAcademicImport({ resourceType = 'departments', rows, csvText, tenant }) {
  const type = String(resourceType || 'departments').toLowerCase();
  const raw = Array.isArray(rows) && rows.length > 0 ? rows : parseDelimitedText(csvText);
  if (!raw.length) return { status: 400, body: { detail: 'No valid rows supplied.' } };
  if (raw.length > 500) return { status: 400, body: { detail: 'Batch limit exceeded (max 500 academic rows).' } };

  const collegeId = tenant?.collegeId;
  if (!collegeId) return { status: 400, body: { detail: 'Institution required.' } };

  const depts = await Department.find({ college_id: collegeId }, 'name code _id').lean();
  const deptByCode = new Map(depts.map((d) => [d.code.toUpperCase(), d]));
  const progs = depts.length ? await Course.find({ department_id: { $in: depts.map((d) => d._id) } }, 'name code department_id _id').lean() : [];
  const progByCode = new Map(progs.map((p) => [p.code.toUpperCase(), p]));
  const subs = await Subject.find({ college_id: collegeId }, 'code _id').lean();
  const subByCode = new Map(subs.map((s) => [s.code.toUpperCase(), s]));
  const rooms = await Classroom.find({ college_id: collegeId }, 'room_number _id').lean();
  const roomCodes = new Set(rooms.map((r) => r.room_number.toUpperCase()));

  const valid = [];
  const errors = [];
  const seenKeys = new Set();

  raw.forEach((r, idx) => {
    const rowNum = idx + 1;
    const rawValues = Object.values(r || {}).map((v) => String(v || ''));
    if (rawValues.some((v) => /^[=+\-@]/.test(v.trim()))) {
      errors.push({ row: rowNum, reason: 'Blocked formula prefix in spreadsheet input' });
      return;
    }

    if (type === 'departments') {
      const name = sanitizeCell(r.name);
      const code = sanitizeCell(r.code).toUpperCase();
      if (!name || !code) return errors.push({ row: rowNum, reason: 'name and code are required' });
      if (deptByCode.has(code) || seenKeys.has(code)) return errors.push({ row: rowNum, code, reason: `Duplicate department code "${code}"` });
      seenKeys.add(code);
      valid.push({ row: rowNum, name, code, hod_email: sanitizeCell(r.hod_email).toLowerCase() || null, campus: sanitizeCell(r.campus) || 'Main Campus', description: sanitizeCell(r.description) });
    } else if (type === 'programmes' || type === 'courses') {
      const deptCode = sanitizeCell(r.department_code).toUpperCase();
      const name = sanitizeCell(r.name);
      const code = sanitizeCell(r.code).toUpperCase();
      const dept = deptByCode.get(deptCode);
      if (!dept) return errors.push({ row: rowNum, code, reason: `Parent department "${deptCode}" not found` });
      if (!name || !code) return errors.push({ row: rowNum, reason: 'name and code are required' });
      if (progByCode.has(code) || seenKeys.has(code)) return errors.push({ row: rowNum, code, reason: `Duplicate programme code "${code}"` });
      seenKeys.add(code);
      valid.push({
        row: rowNum,
        department_id: dept._id.toString(),
        name,
        code,
        qualification_type: sanitizeCell(r.qualification_type) || 'Undergraduate',
        duration_years: Number(r.duration_years) || 4,
        total_semesters: Number(r.total_semesters) || 8,
        curriculum_version: sanitizeCell(r.curriculum_version) || '2026',
      });
    } else if (type === 'subjects') {
      const deptCode = sanitizeCell(r.department_code).toUpperCase();
      const name = sanitizeCell(r.name);
      const code = sanitizeCell(r.code).toUpperCase();
      const dept = deptByCode.get(deptCode);
      if (!dept) return errors.push({ row: rowNum, code, reason: `Department "${deptCode}" not found` });
      if (!name || !code) return errors.push({ row: rowNum, reason: 'name and code are required' });
      if (subByCode.has(code) || seenKeys.has(code)) return errors.push({ row: rowNum, code, reason: `Duplicate subject code "${code}"` });
      seenKeys.add(code);
      valid.push({
        row: rowNum,
        department_id: dept._id.toString(),
        name,
        code,
        semester: Number(r.semester) || 1,
        category: sanitizeCell(r.category) || 'core',
        delivery_mode: ['theory', 'practical', 'hybrid'].includes(sanitizeCell(r.delivery_mode)) ? sanitizeCell(r.delivery_mode) : 'theory',
        credits: Number(r.credits) || 3,
        theory_hours: Number(r.theory_hours) || 3,
        practical_hours: Number(r.practical_hours) || 0,
      });
    } else if (type === 'classrooms') {
      const name = sanitizeCell(r.name);
      const roomNum = sanitizeCell(r.room_number).toUpperCase();
      if (!name || !roomNum) return errors.push({ row: rowNum, reason: 'name and room_number are required' });
      if (roomCodes.has(roomNum) || seenKeys.has(roomNum)) return errors.push({ row: rowNum, code: roomNum, reason: `Duplicate room_number "${roomNum}"` });
      seenKeys.add(roomNum);
      valid.push({
        row: rowNum,
        name,
        room_number: roomNum,
        building: sanitizeCell(r.building) || 'Main Block',
        category: ['classroom', 'laboratory', 'tutorial_room', 'seminar_hall', 'auditorium'].includes(sanitizeCell(r.category)) ? sanitizeCell(r.category) : 'classroom',
        capacity: Number(r.capacity) || 60,
      });
    } else if (type === 'sections') {
      const progCode = sanitizeCell(r.programme_code).toUpperCase();
      const prog = progByCode.get(progCode);
      if (!prog) return errors.push({ row: rowNum, reason: `Programme "${progCode}" not found` });
      const name = sanitizeCell(r.name);
      const ay = sanitizeCell(r.academic_year) || '2026-2027';
      const sem = Number(r.semester) || 1;
      if (!name) return errors.push({ row: rowNum, reason: 'Section name is required' });
      const key = `${prog._id}:${name}:${sem}:${ay}`;
      if (seenKeys.has(key)) return errors.push({ row: rowNum, reason: `Duplicate section key in file` });
      seenKeys.add(key);
      valid.push({
        row: rowNum,
        course_id: prog._id.toString(),
        name,
        code: sanitizeCell(r.code).toUpperCase() || `${progCode}-${name}`,
        semester: sem,
        academic_year: ay,
        classroom: sanitizeCell(r.classroom),
        capacity: Number(r.capacity) || 60,
      });
    } else if (type === 'offerings') {
      const subCode = sanitizeCell(r.subject_code).toUpperCase();
      const sub = subByCode.get(subCode);
      if (!sub) return errors.push({ row: rowNum, reason: `Subject "${subCode}" not found` });
      valid.push({
        row: rowNum,
        subject_id: sub._id.toString(),
        academic_year: sanitizeCell(r.academic_year) || '2026-2027',
        semester: Number(r.semester) || 1,
        section_name: sanitizeCell(r.section_name),
        teacher_email: sanitizeCell(r.teacher_email).toLowerCase() || null,
      });
    } else if (type === 'calendar') {
      const title = sanitizeCell(r.title);
      const sd = new Date(r.start_date);
      const ed = new Date(r.end_date || r.start_date);
      if (!title || Number.isNaN(sd.getTime()) || Number.isNaN(ed.getTime()) || ed < sd) {
        return errors.push({ row: rowNum, reason: 'Valid title and date range required' });
      }
      valid.push({
        row: rowNum,
        title,
        category: sanitizeCell(r.category) || 'institutional_event',
        start_date: sd,
        end_date: ed,
        affects_attendance: String(r.affects_attendance) === 'true',
      });
    } else {
      errors.push({ row: rowNum, reason: `Unsupported import resource type "${type}"` });
    }
  });

  const failedCsv = errors.length
    ? ['Row,Code,Reason', ...errors.map((e) => [e.row, e.code || '', e.reason].map(csvCell).join(','))].join('\n')
    : '';

  return {
    status: 200,
    body: {
      success: true,
      resource_type: type,
      total: raw.length,
      valid_count: valid.length,
      error_count: errors.length,
      valid_rows: valid,
      errors,
      failed_rows_csv: failedCsv,
    },
  };
}

async function confirmAcademicImport({ resourceType = 'departments', rows, csvText, tenant, actorEmail, callerRole, ip = '0.0.0.0' }) {
  const prev = await previewAcademicImport({ resourceType, rows, csvText, tenant });
  if (prev.status !== 200) return prev;

  const { resource_type: type, valid_rows: validRows, errors } = prev.body;
  const collegeId = tenant.collegeId;
  const modelMap = {
    departments: Department,
    programmes: Course,
    courses: Course,
    subjects: Subject,
    classrooms: Classroom,
    sections: Section,
    offerings: SubjectOffering,
    calendar: AcademicCalendarEvent,
  };
  const Model = modelMap[type];
  if (!Model) return { status: 400, body: { detail: `Unsupported import type ${type}` } };

  let insertedCount = 0;
  const skipped = [...errors];
  const docsToCreate = validRows.map((row) => {
    const clean = { ...row };
    delete clean.row;
    if (['departments', 'subjects', 'classrooms', 'offerings', 'calendar'].includes(type)) {
      clean.college_id = collegeId;
    }
    return clean;
  });

  if (docsToCreate.length > 0) {
    try {
      const inserted = await Model.insertMany(docsToCreate, { ordered: false });
      insertedCount = inserted.length;
    } catch (err) {
      if (err.writeErrors && Array.isArray(err.writeErrors)) {
        insertedCount = err.insertedDocs ? err.insertedDocs.length : Math.max(0, docsToCreate.length - err.writeErrors.length);
        for (const we of err.writeErrors) {
          skipped.push({ row: 'db', reason: we.err?.errmsg || 'Duplicate constraint' });
        }
      } else {
        throw err;
      }
    }
  }

  await auditService.log('ACADEMICS_BULK_IMPORTED', actorEmail, callerRole, {
    resource_type: type,
    inserted_count: insertedCount,
    failed_count: skipped.length,
    college_id: collegeId,
  }, ip, { module: 'ACADEMIC', collegeId });

  return {
    status: 201,
    body: {
      success: insertedCount > 0 && skipped.length === 0,
      partial_success: insertedCount > 0 && skipped.length > 0,
      resource_type: type,
      inserted_count: insertedCount,
      failed_count: skipped.length,
      errors: skipped,
      message: `Academic import (${type}): ${insertedCount} created, ${skipped.length} failed/skipped.`,
    },
  };
}

async function exportAcademicResources({ resourceType, records, tenant, actorEmail, callerRole, format = 'csv', ip = '0.0.0.0' }) {
  const cleanFormat = String(format || 'csv').toLowerCase() === 'excel' ? 'excel' : 'csv';
  const sep = cleanFormat === 'excel' ? '\t' : ',';
  const ext = cleanFormat === 'excel' ? 'xls' : 'csv';
  const mime = cleanFormat === 'excel' ? 'application/vnd.ms-excel; charset=utf-8' : 'text/csv; charset=utf-8';

  const headers = ['ID', 'Name / Title', 'Code', 'Status', 'Department / Parent', 'Metadata', 'Created'];
  const lines = [headers.map(csvCell).join(sep)];

  for (const r of records) {
    lines.push([
      r.id || r._id?.toString() || '',
      r.name || r.title || '',
      r.code || r.room_number || r.version_label || '',
      r.status || r.availability || 'active',
      r.department_id?.code || r.department_id || r.campus_id || r.academic_year || '',
      r.semester ? `Sem ${r.semester}` : (r.capacity ? `Cap ${r.capacity}` : (r.category || '')),
      r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : '',
    ].map(csvCell).join(sep));
  }

  await auditService.log('ACADEMICS_EXPORTED', actorEmail, callerRole, {
    resource_type: resourceType,
    count: records.length,
    format: cleanFormat,
    college_id: tenant?.collegeId || null,
  }, ip, { module: 'ACADEMIC', collegeId: tenant?.collegeId || null });

  return {
    content: lines.join('\n'),
    filename: `academics_${resourceType}_${new Date().toISOString().slice(0, 10)}.${ext}`,
    mime,
  };
}

module.exports = {
  getAcademicImportTemplate,
  previewAcademicImport,
  confirmAcademicImport,
  exportAcademicResources,
};
