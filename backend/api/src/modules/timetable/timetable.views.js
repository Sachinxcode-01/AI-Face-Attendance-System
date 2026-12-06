'use strict';

const mongoose = require('mongoose');
const TimetableVersion = require('../../models/TimetableVersion');
const RecurringScheduleRule = require('../../models/RecurringScheduleRule');
const ScheduledOccurrence = require('../../models/ScheduledOccurrence');
const Classroom = require('../../models/Classroom');
const Holiday = require('../../models/Holiday');
const Session = require('../../models/Session');
const FacultySubstitution = require('../../models/FacultySubstitution');
const FacultyWorkloadPolicy = require('../../models/FacultyWorkloadPolicy');
const { detectFacultyConflicts } = require('../faculty/faculty.workload');
const {
  resolveCollegeContext,
  serializeDoc,
  toDateKey,
  getDayNameUtc,
  csvCell,
  buildIcsFromEntries,
} = require('./timetable.helpers');
const { detectVersionConflicts } = require('./timetable.constraints');
const { createVersion, createRule } = require('./timetable.engine');

async function getTimetableDashboard(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const today = toDateKey(new Date());
  const [
    publishedCount,
    draftCount,
    pendingApprovalCount,
    todayScheduled,
    todayConducted,
    upcomingCount,
    cancelledCount,
    rescheduledCount,
    unassignedRules,
    pendingSubs,
    availableRooms,
    ttConflictsRes,
    facConflictsRes,
  ] = await Promise.all([
    TimetableVersion.countDocuments({ college_id: ctx.collegeId, status: 'published' }),
    TimetableVersion.countDocuments({ college_id: ctx.collegeId, status: { $in: ['draft', 'validated'] } }),
    TimetableVersion.countDocuments({ college_id: ctx.collegeId, status: { $in: ['pending_approval', 'approved'] } }),
    ScheduledOccurrence.countDocuments({ college_id: ctx.collegeId, date: today, status: { $in: ['published', 'scheduled', 'rescheduled'] } }),
    Session.countDocuments({ college_id: ctx.collegeIdStr, start_time: { $gte: new Date(`${today}T00:00:00.000Z`) }, status: { $nin: ['scheduled', 'ready', 'cancelled'] } }),
    ScheduledOccurrence.countDocuments({ college_id: ctx.collegeId, date: { $gt: today }, status: { $in: ['published', 'scheduled', 'rescheduled'] } }),
    ScheduledOccurrence.countDocuments({ college_id: ctx.collegeId, status: 'cancelled' }),
    ScheduledOccurrence.countDocuments({ college_id: ctx.collegeId, status: 'rescheduled' }),
    RecurringScheduleRule.countDocuments({ college_id: ctx.collegeId, status: { $in: ['draft', 'active'] }, $or: [{ teacher_email: '' }, { room: '' }] }),
    FacultySubstitution.countDocuments({ college_id: ctx.collegeId, status: { $in: ['pending', 'approved', 'scheduled'] } }),
    Classroom.countDocuments({ college_id: ctx.collegeId, availability: 'available' }),
    detectVersionConflicts(tenant, null),
    detectFacultyConflicts(tenant).catch(() => ({ body: { conflicts: [] } })),
  ]);

  const ttConflicts = ttConflictsRes.body.conflicts || [];
  const facConflicts = facConflictsRes.body?.conflicts || [];
  const facultyConflictsCount = ttConflicts.filter((c) => c.category === 'faculty_conflict' || c.category === 'faculty_availability').length;
  const classroomConflictsCount = ttConflicts.filter((c) => c.category === 'classroom_conflict' || c.category === 'classroom_unavailable').length;
  const sectionConflictsCount = ttConflicts.filter((c) => c.category === 'section_conflict').length;
  const workloadViolationsCount = facConflicts.filter((c) => c.category === 'max_workload_violation' || c.category === 'daily_limit_violation').length;

  return {
    status: 200,
    body: {
      success: true,
      metrics: {
        published_timetables: publishedCount,
        draft_timetables: draftCount,
        pending_publication: pendingApprovalCount,
        todays_scheduled_lectures: todayScheduled,
        todays_conducted_lectures: todayConducted,
        upcoming_lectures: upcomingCount,
        cancelled_lectures: cancelledCount,
        rescheduled_lectures: rescheduledCount,
        unassigned_lectures: unassignedRules,
        faculty_conflicts: facultyConflictsCount,
        classroom_conflicts: classroomConflictsCount,
        section_conflicts: sectionConflictsCount,
        pending_substitutions: pendingSubs,
        available_classrooms: availableRooms,
        faculty_workload_violations: workloadViolationsCount,
      },
    },
  };
}

async function getUnifiedScheduleView(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const viewMode = String(query.view || 'weekly'); // daily, weekly, monthly, section, teacher, classroom, laboratory, department, programme, institution
  const dateRef = toDateKey(query.date || new Date());
  const occFilter = { college_id: ctx.collegeId, status: { $ne: 'archived' } };
  const ruleFilter = { college_id: ctx.collegeId, status: { $ne: 'archived' } };

  if (query.version_id && mongoose.Types.ObjectId.isValid(query.version_id)) {
    occFilter.timetable_version_id = query.version_id;
    ruleFilter.timetable_version_id = query.version_id;
  }
  if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) {
    occFilter.department_id = query.department_id;
    ruleFilter.department_id = query.department_id;
  }
  if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) {
    occFilter.programme_id = query.programme_id;
    ruleFilter.programme_id = query.programme_id;
  }
  if (query.section_id && mongoose.Types.ObjectId.isValid(query.section_id)) {
    occFilter.section_id = query.section_id;
    ruleFilter.section_id = query.section_id;
  }
  if (query.teacher_email) {
    occFilter.teacher_email = String(query.teacher_email).trim().toLowerCase();
    ruleFilter.teacher_email = String(query.teacher_email).trim().toLowerCase();
  }
  if (query.room) {
    occFilter.room = String(query.room).trim().toUpperCase();
    ruleFilter.room = String(query.room).trim().toUpperCase();
  }
  if (viewMode === 'laboratory') {
    occFilter.session_type = { $in: ['lab', 'practical'] };
    ruleFilter.session_type = { $in: ['lab', 'practical'] };
  }
  if (viewMode === 'daily') {
    occFilter.date = dateRef;
  } else if (query.start_date && query.end_date) {
    occFilter.date = { $gte: toDateKey(query.start_date), $lte: toDateKey(query.end_date) };
  }

  const [occurrences, rules, holidays] = await Promise.all([
    ScheduledOccurrence.find(occFilter).sort({ date: 1, start_time: 1 }).limit(300).lean(),
    RecurringScheduleRule.find(ruleFilter).sort({ start_time: 1 }).limit(300).lean(),
    Holiday.find({ $or: [{ college_id: ctx.collegeIdStr }, { college_id: null }], status: { $ne: 'archived' } }).sort({ date: 1 }).lean(),
  ]);

  let filteredOccs = occurrences;
  let filteredRules = rules;
  if (query.q && String(query.q).trim()) {
    const q = String(query.q).trim().toLowerCase();
    filteredOccs = occurrences.filter((o) =>
      `${o.subject} ${o.user_id} ${o.room} ${o.teacher_email}`.toLowerCase().includes(q)
    );
    filteredRules = rules.filter((r) =>
      `${r.subject} ${r.user_id} ${r.room} ${r.teacher_email}`.toLowerCase().includes(q)
    );
  }

  return {
    status: 200,
    body: {
      success: true,
      view: viewMode,
      date: dateRef,
      occurrences: filteredOccs.map(serializeDoc),
      rules: filteredRules.map(serializeDoc),
      holidays: holidays.map((h) => ({ id: h._id.toString(), title: h.title, date: toDateKey(h.date) })),
    },
  };
}

async function getTimetableAnalytics(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const [occStats, ruleStats, roomCount] = await Promise.all([
    ScheduledOccurrence.aggregate([
      { $match: { college_id: ctx.collegeId } },
      { $group: { _id: '$status', count: { $sum: 1 }, minutes: { $sum: '$duration_minutes' } } },
    ]),
    RecurringScheduleRule.aggregate([
      { $match: { college_id: ctx.collegeId, status: { $ne: 'archived' } } },
      { $group: { _id: '$session_type', count: { $sum: 1 }, minutes: { $sum: '$duration_minutes' } } },
    ]),
    Classroom.countDocuments({ college_id: ctx.collegeId, availability: 'available' }),
  ]);

  const byStatus = {};
  for (const row of occStats) byStatus[row._id] = { count: row.count, hours: +(row.minutes / 60).toFixed(1) };

  const byType = {};
  for (const row of ruleStats) byType[row._id] = { count: row.count, hours: +(row.minutes / 60).toFixed(1) };

  return {
    status: 200,
    body: {
      success: true,
      analytics: {
        occurrence_status_breakdown: byStatus,
        session_type_breakdown: byType,
        available_rooms: roomCount,
      },
    },
  };
}

function getTemplateCsv() {
  return {
    filename: 'smartface_timetable_import_template.csv',
    content: 'user_id,subject,subject_code,day_of_week,start_time,end_time,room,teacher_email,session_type,academic_year\nCSE_3_A,Data Structures,CS301,Monday,09:00,10:00,LH-201,prof@campus.edu,lecture,2026-2027\n',
  };
}

async function validateImportRows(ctx, rows = []) {
  const valid = [];
  const errors = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const userId = String(r.user_id || r.section_code || '').trim().toUpperCase();
    const subject = String(r.subject || r.subject_offering_identifier || '').trim();
    const day = String(r.day_of_week || r.day || '').trim();
    const startTime = String(r.start_time || '').trim();
    const endTime = String(r.end_time || '').trim();
    if (!userId || !subject || !day || !startTime || !endTime) {
      errors.push({ row: i + 1, reason: 'user_id, subject, day_of_week, start_time, and end_time are required.' });
      continue;
    }
    valid.push({
      row: i + 1,
      user_id: userId,
      subject,
      subject_code: String(r.subject_code || '').trim().toUpperCase(),
      day,
      start_time: startTime,
      end_time: endTime,
      room: String(r.room || r.classroom_code || '').trim().toUpperCase(),
      teacher_email: String(r.teacher_email || r.faculty_identifier || '').trim().toLowerCase(),
      session_type: String(r.session_type || 'lecture').toLowerCase(),
      academic_year: String(r.academic_year || '2026-2027').trim(),
    });
  }
  return { valid, errors };
}

async function previewTimetableImport(tenant, rows = []) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!Array.isArray(rows) || rows.length === 0) return { status: 400, body: { detail: 'rows array is required.' } };
  const { valid, errors } = await validateImportRows(ctx, rows.slice(0, 200));
  return { status: 200, body: { success: true, valid_count: valid.length, error_count: errors.length, valid_rows: valid, errors } };
}

async function confirmTimetableImport(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const { valid, errors } = await validateImportRows(ctx, (body.rows || []).slice(0, 200));

  let versionId = body.version_id;
  if (!versionId || !mongoose.Types.ObjectId.isValid(versionId)) {
    const vRes = await createVersion(tenant, { name: body.draft_name || `Imported Draft ${toDateKey(new Date())}` }, actor);
    if (vRes.status >= 300) return vRes;
    versionId = vRes.body.version.id;
  }

  const created = [];
  const allErrors = [...errors];
  for (const r of valid) {
    const out = await createRule(tenant, versionId, r, actor);
    if (out.status < 300) created.push(out.body.rule);
    else allErrors.push({ row: r.row, reason: out.body.detail });
  }

  return {
    status: 200,
    body: {
      success: allErrors.length === 0,
      draft_version_id: versionId,
      imported_count: created.length,
      error_count: allErrors.length,
      errors: allErrors,
    },
  };
}

async function exportTimetableReport(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const format = String(query.format || 'csv').toLowerCase();

  const viewRes = await getUnifiedScheduleView(tenant, query);
  if (viewRes.status !== 200) return viewRes;
  const rows = viewRes.body.occurrences.length > 0 ? viewRes.body.occurrences : viewRes.body.rules;

  if (format === 'ics') {
    return {
      status: 200,
      contentType: 'text/calendar; charset=utf-8',
      filename: 'smartface_timetable_enterprise.ics',
      content: buildIcsFromEntries(rows, 'SmartFace Institutional Timetable'),
    };
  }

  const headers = ['Date / Pattern', 'Day', 'Start Time', 'End Time', 'Group / Section', 'Subject', 'Code', 'Room', 'Teacher Email', 'Substitute', 'Type', 'Status'];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([
      r.date || r.pattern || '',
      r.day || (r.days_of_week || []).join('/'),
      r.start_time,
      r.end_time,
      r.user_id,
      r.subject,
      r.subject_code,
      r.room,
      r.teacher_email,
      r.substitute_faculty || '',
      r.session_type,
      r.status,
    ].map(csvCell).join(','));
  }

  return {
    status: 200,
    contentType: format === 'excel' ? 'application/vnd.ms-excel; charset=utf-8' : 'text/csv; charset=utf-8',
    filename: `smartface_timetable.${format === 'excel' ? 'xls' : 'csv'}`,
    content: lines.join('\n'),
  };
}

module.exports = {
  getTimetableDashboard,
  getUnifiedScheduleView,
  getTimetableAnalytics,
  getTemplateCsv,
  previewTimetableImport,
  confirmTimetableImport,
  exportTimetableReport,
};
