'use strict';

const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Subject = require('../../models/Subject');
const SubjectOffering = require('../../models/SubjectOffering');
const Section = require('../../models/Section');
const Classroom = require('../../models/Classroom');
const AcademicYear = require('../../models/AcademicYear');
const AcademicTerm = require('../../models/AcademicTerm');
const Timetable = require('../../models/Timetable');
const User = require('../../models/User');

/**
 * Academic Configuration Validation Centre: inspects authoritative DB state
 * for misconfigurations, missing assignments, unavailable classrooms, and invalid dates.
 */
async function runAcademicValidation(tenant) {
  const collegeId = tenant?.collegeId;
  if (!collegeId) return { issues: [], summary: { total: 0, critical: 0, warning: 0 } };

  const depts = await Department.find({ college_id: collegeId, status: { $ne: 'archived' } }, 'name code').lean();
  const deptIds = depts.map((d) => d._id);
  const progs = deptIds.length > 0 ? await Course.find({ department_id: { $in: deptIds }, status: { $ne: 'archived' } }, 'name code').lean() : [];
  const progIds = progs.map((p) => p._id);

  const [
    unassignedOfferings,
    activeOfferings,
    subjectsWithoutProg,
    sectionsNoTerm,
    unavailableRooms,
    timetables,
    years,
    terms,
    activeFaculty,
  ] = await Promise.all([
    SubjectOffering.find({ college_id: collegeId, status: 'active', $or: [{ teacher_email: null }, { teacher_email: '' }] }).populate('subject_id', 'name code').lean(),
    SubjectOffering.find({ college_id: collegeId, status: 'active', teacher_email: { $nin: [null, ''] } }).populate('subject_id', 'name code').lean(),
    Subject.find({ college_id: collegeId, status: 'active', course_id: null, $or: [{ applicable_programmes: { $size: 0 } }, { applicable_programmes: { $exists: false } }] }, 'name code semester').lean(),
    progIds.length ? Section.find({ course_id: { $in: progIds }, status: 'active', term_id: null }, 'name semester academic_year').lean() : [],
    Classroom.find({ college_id: collegeId, availability: { $in: ['under_maintenance', 'inactive'] } }, 'room_number name availability').lean(),
    Timetable.find({ college_id: collegeId.toString(), status: { $ne: 'archived' }, is_cancelled: { $ne: true } }, 'subject day time room teacher_email user_id').lean(),
    AcademicYear.find({ college_id: collegeId, status: { $ne: 'archived' } }, 'name start_date end_date').lean(),
    AcademicTerm.find({ college_id: collegeId, status: { $ne: 'archived' } }, 'name academic_year academic_year_id start_date end_date').lean(),
    User.find({ college_id: collegeId.toString(), role: { $in: ['teacher', 'hod', 'principal', 'admin'] }, account_status: 'active' }, 'email').lean(),
  ]);

  const issues = [];
  const activeFacultySet = new Set(activeFaculty.map((u) => u.email.toLowerCase()));
  const unavailableRoomMap = new Map(unavailableRooms.map((r) => [r.room_number.toUpperCase(), r]));
  const yearMap = new Map(years.map((y) => [y._id.toString(), y]));

  for (const off of unassignedOfferings) {
    issues.push({
      id: `off_unassigned_${off._id}`,
      severity: 'critical',
      category: 'subject_offering',
      resource_id: off._id.toString(),
      title: `Subject Offering without faculty: ${off.subject_id?.code || 'Subject'}`,
      detail: `Sem ${off.semester} (${off.academic_year || 'term unset'}) has no active teacher assigned.`,
      target_tab: 'offerings',
    });
  }

  for (const off of activeOfferings) {
    if (off.teacher_email && !activeFacultySet.has(off.teacher_email.toLowerCase())) {
      issues.push({
        id: `off_inactive_faculty_${off._id}`,
        severity: 'critical',
        category: 'subject_offering',
        resource_id: off._id.toString(),
        title: `Offering assigned to inactive/missing faculty: ${off.teacher_email}`,
        detail: `${off.subject_id?.code || 'Subject'} references ${off.teacher_email} who is not an active institutional teacher.`,
        target_tab: 'offerings',
      });
    }
  }

  for (const sub of subjectsWithoutProg) {
    issues.push({
      id: `sub_no_prog_${sub._id}`,
      severity: 'warning',
      category: 'subject',
      resource_id: sub._id.toString(),
      title: `Subject missing Programme mapping: ${sub.code} (${sub.name})`,
      detail: `Semester ${sub.semester} subject has no linked programme/course.`,
      target_tab: 'subjects',
    });
  }

  for (const sec of sectionsNoTerm) {
    issues.push({
      id: `sec_no_term_${sec._id}`,
      severity: 'warning',
      category: 'section',
      resource_id: sec._id.toString(),
      title: `Section missing Academic Term link: ${sec.name}`,
      detail: `Semester ${sec.semester} (${sec.academic_year}) has no explicit term_id bound.`,
      target_tab: 'sections',
    });
  }

  for (const tt of timetables) {
    if (tt.room && unavailableRoomMap.has(tt.room.toUpperCase())) {
      const rm = unavailableRoomMap.get(tt.room.toUpperCase());
      issues.push({
        id: `tt_unavail_room_${tt._id}`,
        severity: 'critical',
        category: 'timetable',
        resource_id: tt._id.toString(),
        title: `Timetable references ${rm.availability} room: ${tt.room}`,
        detail: `${tt.subject} (${tt.day} ${tt.time}) for ${tt.user_id} is booked in unavailable facility ${rm.name}.`,
        target_tab: 'timetable',
      });
    }
  }

  for (const term of terms) {
    if (term.academic_year_id && yearMap.has(term.academic_year_id.toString())) {
      const yr = yearMap.get(term.academic_year_id.toString());
      if (new Date(term.start_date) < new Date(yr.start_date) || new Date(term.end_date) > new Date(yr.end_date)) {
        issues.push({
          id: `term_date_range_${term._id}`,
          severity: 'warning',
          category: 'academic_term',
          resource_id: term._id.toString(),
          title: `Term dates fall outside Academic Year "${yr.name}": ${term.name}`,
          detail: `Term bounds (${new Date(term.start_date).toISOString().slice(0, 10)} to ${new Date(term.end_date).toISOString().slice(0, 10)}) exceed parent year range.`,
          target_tab: 'years_terms',
        });
      }
    }
  }

  const critical = issues.filter((i) => i.severity === 'critical').length;
  const warning = issues.filter((i) => i.severity === 'warning').length;
  return {
    issues,
    summary: { total: issues.length, critical, warning },
    checked_at: new Date().toISOString(),
  };
}

module.exports = {
  runAcademicValidation,
};
