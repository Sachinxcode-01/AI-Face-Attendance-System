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
const CampusDevice = require('../../models/CampusDevice');
const Timetable = require('../../models/Timetable');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const Leave = require('../../models/Leave');
const AttendanceDispute = require('../../models/AttendanceDispute');
const User = require('../../models/User');
const { evaluateDependencies: baseEval } = require('../admin/dependency.service');

async function inspectAcademicDependencies(resourceType, resourceId, tenant) {
  const type = String(resourceType || '').toLowerCase();
  if (!mongoose.Types.ObjectId.isValid(resourceId)) {
    return { invalidId: true, found: false };
  }

  // Reuse base dependency evaluator for user, department, course, subject, section, academic_year
  if (['user', 'department', 'course', 'programme', 'subject', 'section', 'academic_year'].includes(type)) {
    const mapped = type === 'programme' ? 'course' : type;
    const base = await baseEval(mapped, resourceId, tenant);
    if (!base.found || base.forbidden) return base;

    // Enrich with newly added entities where relevant
    if (mapped === 'course') {
      const [curricula, offerings, cohorts] = await Promise.all([
        Curriculum.countDocuments({ programme_id: resourceId, status: { $ne: 'archived' } }),
        SubjectOffering.countDocuments({ programme_id: resourceId, status: { $in: ['draft', 'active'] } }),
        AcademicCohort.countDocuments({ programme_id: resourceId, status: { $ne: 'archived' } }),
      ]);
      const reasons = [...(base.blockingReasons || [])];
      if (curricula > 0) reasons.push(`${curricula} curriculum version(s)`);
      if (offerings > 0) reasons.push(`${offerings} subject offering(s)`);
      if (cohorts > 0) reasons.push(`${cohorts} academic cohort(s)`);
      return {
        ...base,
        summary: { ...base.summary, curricula, subject_offerings: offerings, cohorts },
        blockingReasons: reasons,
        safeToDelete: base.safeToDelete && curricula === 0 && offerings === 0 && cohorts === 0,
      };
    }
    return base;
  }

  const cid = tenant?.collegeId || null;

  if (type === 'campus') {
    const campus = await Campus.findById(resourceId).lean();
    if (!campus) return { found: false };
    if (!tenant.isSuperAdmin && cid && campus.college_id.toString() !== cid) return { found: true, forbidden: true };

    const [departments, classrooms, students, faculty, devices, sessions] = await Promise.all([
      Department.countDocuments({ college_id: campus.college_id, $or: [{ campus_id: resourceId }, { campus: campus.name }], status: { $ne: 'archived' } }),
      Classroom.countDocuments({ college_id: campus.college_id, campus_id: resourceId, availability: { $ne: 'archived' } }),
      User.countDocuments({ college_id: campus.college_id.toString(), campus: campus.name, role: 'student', account_status: 'active' }),
      User.countDocuments({ college_id: campus.college_id.toString(), campus: campus.name, role: { $in: ['teacher', 'hod'] }, account_status: 'active' }),
      CampusDevice.countDocuments({ college_id: campus.college_id.toString(), campus: campus.name, status: { $ne: 'archived' } }),
      Session.countDocuments({ college_id: campus.college_id.toString(), is_active: true }),
    ]);

    const blockingReasons = [];
    if (departments > 0) blockingReasons.push(`${departments} active department(s)`);
    if (classrooms > 0) blockingReasons.push(`${classrooms} classroom(s)/lab(s)`);
    if (students > 0) blockingReasons.push(`${students} active student(s)`);
    if (faculty > 0) blockingReasons.push(`${faculty} active faculty member(s)`);
    if (devices > 0) blockingReasons.push(`${devices} campus device(s)`);
    const total = departments + classrooms + students + faculty + devices;

    return {
      found: true,
      resourceType: 'campus',
      resourceLabel: `${campus.name} (${campus.code})`,
      summary: { departments, classrooms, students, faculty, devices, active_sessions: sessions },
      blockingReasons,
      safeToDelete: total === 0,
      safeToArchive: total === 0 && sessions === 0,
      recommendedAction: total > 0 ? 'resolve_dependencies' : 'delete',
    };
  }

  if (type === 'classroom') {
    const room = await Classroom.findById(resourceId).lean();
    if (!room) return { found: false };
    if (!tenant.isSuperAdmin && cid && room.college_id.toString() !== cid) return { found: true, forbidden: true };

    const [sections, timetables, activeSessions] = await Promise.all([
      Section.countDocuments({ $or: [{ classroom_id: resourceId }, { classroom: room.room_number }], status: 'active' }),
      Timetable.countDocuments({ college_id: room.college_id.toString(), room: room.room_number, status: { $ne: 'archived' } }),
      Session.countDocuments({ college_id: room.college_id.toString(), room: room.room_number, is_active: true }),
    ]);
    const blockingReasons = [];
    if (sections > 0) blockingReasons.push(`${sections} assigned section(s)`);
    if (timetables > 0) blockingReasons.push(`${timetables} timetable slot(s)`);
    if (activeSessions > 0) blockingReasons.push(`${activeSessions} live session(s)`);

    return {
      found: true,
      resourceType: 'classroom',
      resourceLabel: `${room.name} (${room.room_number})`,
      summary: { sections, timetables, active_sessions: activeSessions },
      blockingReasons,
      safeToDelete: sections === 0 && timetables === 0 && activeSessions === 0,
      safeToArchive: activeSessions === 0,
      recommendedAction: blockingReasons.length > 0 ? 'archive' : 'delete',
    };
  }

  if (type === 'curriculum') {
    const cur = await Curriculum.findById(resourceId).lean();
    if (!cur) return { found: false };
    if (!tenant.isSuperAdmin && cid && cur.college_id.toString() !== cid) return { found: true, forbidden: true };
    const [cohorts, offerings] = await Promise.all([
      AcademicCohort.countDocuments({ curriculum_id: resourceId, status: { $ne: 'archived' } }),
      SubjectOffering.countDocuments({ curriculum_id: resourceId, status: { $ne: 'archived' } }),
    ]);
    const blockingReasons = [];
    if (cur.status === 'published') blockingReasons.push('published immutable curriculum version');
    if (cohorts > 0) blockingReasons.push(`${cohorts} assigned cohort(s)`);
    if (offerings > 0) blockingReasons.push(`${offerings} active offering(s)`);
    return {
      found: true,
      resourceType: 'curriculum',
      resourceLabel: `${cur.name} (v${cur.version_label})`,
      summary: { published: cur.status === 'published' ? 1 : 0, cohorts, offerings },
      blockingReasons,
      safeToDelete: cur.status === 'draft' && cohorts === 0 && offerings === 0,
      safeToArchive: cohorts === 0 && offerings === 0,
      recommendedAction: cur.status === 'published' ? 'archive' : 'delete',
    };
  }

  if (type === 'subject_offering' || type === 'offering') {
    const off = await SubjectOffering.findById(resourceId).lean();
    if (!off) return { found: false };
    if (!tenant.isSuperAdmin && cid && off.college_id.toString() !== cid) return { found: true, forbidden: true };
    const [sessions, timetables] = await Promise.all([
      Session.countDocuments({ college_id: off.college_id.toString(), subject_offering_id: resourceId }),
      Timetable.countDocuments({ college_id: off.college_id.toString(), subject_id: off.subject_id.toString(), status: { $ne: 'archived' } }),
    ]);
    const blockingReasons = [];
    if (sessions > 0) blockingReasons.push(`${sessions} recorded attendance session(s)`);
    if (timetables > 0) blockingReasons.push(`${timetables} linked timetable slot(s)`);
    return {
      found: true,
      resourceType: 'subject_offering',
      resourceLabel: `Offering ${off.academic_year} Sem ${off.semester}`,
      summary: { sessions, timetables },
      blockingReasons,
      safeToDelete: sessions === 0 && timetables === 0 && off.status === 'draft',
      safeToArchive: true,
      recommendedAction: sessions > 0 ? 'close_or_archive' : 'delete',
    };
  }

  if (type === 'academic_term' || type === 'term') {
    const term = await AcademicTerm.findById(resourceId).lean();
    if (!term) return { found: false };
    if (!tenant.isSuperAdmin && cid && term.college_id.toString() !== cid) return { found: true, forbidden: true };

    const termScope = { college_id: term.college_id.toString() };
    const [openSessions, pendingLeaves, pendingDisputes, activeOfferings, sectionsCount] = await Promise.all([
      Session.countDocuments({ ...termScope, is_active: true }),
      Leave.countDocuments({ ...termScope, status: { $in: ['Pending', 'Clarification'] } }),
      AttendanceDispute.countDocuments({ ...termScope, status: { $in: ['Pending', 'Escalated'] } }),
      SubjectOffering.countDocuments({ college_id: term.college_id, term_id: resourceId, status: 'active' }),
      Section.countDocuments({ term_id: resourceId, status: 'active' }),
    ]);

    const blockingReasons = [];
    if (openSessions > 0) blockingReasons.push(`${openSessions} open attendance session(s)`);
    if (pendingLeaves > 0) blockingReasons.push(`${pendingLeaves} pending leave decision(s)`);
    if (pendingDisputes > 0) blockingReasons.push(`${pendingDisputes} pending attendance dispute(s)`);

    return {
      found: true,
      resourceType: 'academic_term',
      resourceLabel: `${term.name} (${term.academic_year})`,
      summary: {
        open_sessions: openSessions,
        pending_leaves: pendingLeaves,
        pending_disputes: pendingDisputes,
        active_offerings: activeOfferings,
        active_sections: sectionsCount,
      },
      blockingReasons,
      safeToClose: openSessions === 0 && pendingLeaves === 0 && pendingDisputes === 0,
      safeToDelete: term.status === 'draft' && activeOfferings === 0 && sectionsCount === 0,
      safeToArchive: term.status === 'closed' || (openSessions === 0 && activeOfferings === 0),
      recommendedAction: blockingReasons.length > 0 ? 'resolve_pending_operations' : 'close',
    };
  }

  if (type === 'cohort') {
    const cohort = await AcademicCohort.findById(resourceId).lean();
    if (!cohort) return { found: false };
    if (!tenant.isSuperAdmin && cid && cohort.college_id.toString() !== cid) return { found: true, forbidden: true };
    const sections = await Section.countDocuments({ cohort_id: resourceId, status: { $ne: 'archived' } });
    return {
      found: true,
      resourceType: 'cohort',
      resourceLabel: `${cohort.name} (${cohort.code})`,
      summary: { sections },
      blockingReasons: sections > 0 ? [`${sections} active section(s)`] : [],
      safeToDelete: sections === 0,
      safeToArchive: true,
      recommendedAction: sections > 0 ? 'archive' : 'delete',
    };
  }

  if (type === 'calendar_event' || type === 'holiday') {
    return {
      found: true,
      resourceType: type,
      resourceLabel: type,
      summary: { completed_attendance_preserved: true },
      blockingReasons: [],
      safeToDelete: true,
      safeToArchive: true,
      recommendedAction: 'archive',
    };
  }

  return { unsupportedType: true, found: false };
}

module.exports = {
  inspectAcademicDependencies,
};
