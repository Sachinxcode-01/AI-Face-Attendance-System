'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Subject = require('../../models/Subject');
const Section = require('../../models/Section');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const Leave = require('../../models/Leave');
const AttendanceDispute = require('../../models/AttendanceDispute');
const Timetable = require('../../models/Timetable');
const GuardianRelationship = require('../../models/GuardianRelationship');
const AcademicYear = require('../../models/AcademicYear');
const { buildTenantUserFilter, isSameTenant } = require('../../utils/tenantScope');

/**
 * Evaluate authoritative database dependencies before destructive or lifecycle operations.
 * Returns { found, forbidden, summary, blockingReasons, safeToDelete, safeToArchive }.
 */
async function evaluateDependencies(resourceType, resourceId, tenant) {
  const type = String(resourceType || '').toLowerCase();

  if (!mongoose.Types.ObjectId.isValid(resourceId)) {
    return { invalidId: true, found: false };
  }

  if (type === 'user' || type === 'student' || type === 'teacher' || type === 'parent') {
    const user = await User.findById(resourceId).lean();
    if (!user) return { found: false };
    if (!isSameTenant(tenant, user)) return { found: true, forbidden: true };

    const email = user.email.toLowerCase();
    const [
      attendanceCount,
      teacherSessionCount,
      activeSessionCount,
      leaveCount,
      disputeCount,
      guardianLinksCount,
      timetableSlotsCount,
    ] = await Promise.all([
      Attendance.countDocuments({ student_email: email }),
      Session.countDocuments({ teacher_id: email }),
      Session.countDocuments({ teacher_id: email, is_active: true }),
      Leave.countDocuments({ user_id: email }),
      AttendanceDispute.countDocuments({ student_email: email }),
      GuardianRelationship.countDocuments({ $or: [{ student_email: email }, { parent_email: email }], status: 'active' }),
      Timetable.countDocuments({ $or: [{ teacher_email: email }, { user_id: email.toUpperCase() }] }),
    ]);

    const historicalRecords = attendanceCount + teacherSessionCount + leaveCount + disputeCount;
    const blockingReasons = [];
    if (attendanceCount > 0) blockingReasons.push(`${attendanceCount} historical attendance record(s)`);
    if (teacherSessionCount > 0) blockingReasons.push(`${teacherSessionCount} conducted teaching session(s)`);
    if (leaveCount > 0) blockingReasons.push(`${leaveCount} leave application(s)`);
    if (disputeCount > 0) blockingReasons.push(`${disputeCount} attendance dispute(s)`);
    if (guardianLinksCount > 0) blockingReasons.push(`${guardianLinksCount} active guardian relationship(s)`);
    if (timetableSlotsCount > 0) blockingReasons.push(`${timetableSlotsCount} assigned timetable slot(s)`);
    if (activeSessionCount > 0) blockingReasons.push(`${activeSessionCount} currently active attendance session(s)`);

    return {
      found: true,
      resourceType: user.role,
      resourceLabel: `${user.full_name} (${user.email})`,
      summary: {
        attendance_records: attendanceCount,
        teaching_sessions: teacherSessionCount,
        active_sessions: activeSessionCount,
        leave_requests: leaveCount,
        disputes: disputeCount,
        guardian_links: guardianLinksCount,
        timetable_slots: timetableSlotsCount,
      },
      blockingReasons,
      safeToDelete: historicalRecords === 0 && guardianLinksCount === 0 && timetableSlotsCount === 0,
      safeToArchive: activeSessionCount === 0,
      recommendedAction: historicalRecords > 0 ? 'archive' : 'delete',
    };
  }

  if (type === 'department') {
    const dept = await Department.findById(resourceId).lean();
    if (!dept) return { found: false };
    if (!tenant.isSuperAdmin && tenant.collegeId && dept.college_id.toString() !== tenant.collegeId) {
      return { found: true, forbidden: true };
    }
    const [coursesCount, subjectsCount, studentsCount, facultyCount, activeSessionsCount] = await Promise.all([
      Course.countDocuments({ department_id: resourceId, status: { $ne: 'archived' } }),
      Subject.countDocuments({ department_id: resourceId, status: { $ne: 'archived' } }),
      User.countDocuments(buildTenantUserFilter(tenant, { department: dept.name, role: 'student', account_status: { $ne: 'archived' } })),
      User.countDocuments(buildTenantUserFilter(tenant, { department: dept.name, role: { $in: ['teacher', 'hod'] }, account_status: { $ne: 'archived' } })),
      Session.countDocuments({ college_id: dept.college_id.toString(), department: dept.name, is_active: true }),
    ]);

    const blockingReasons = [];
    if (coursesCount > 0) blockingReasons.push(`${coursesCount} active course(s)`);
    if (subjectsCount > 0) blockingReasons.push(`${subjectsCount} active subject(s)`);
    if (studentsCount > 0) blockingReasons.push(`${studentsCount} active student(s)`);
    if (facultyCount > 0) blockingReasons.push(`${facultyCount} active faculty member(s)`);
    if (activeSessionsCount > 0) blockingReasons.push(`${activeSessionsCount} live attendance session(s)`);

    return {
      found: true,
      resourceType: 'department',
      resourceLabel: `${dept.name} (${dept.code})`,
      summary: {
        courses: coursesCount,
        subjects: subjectsCount,
        students: studentsCount,
        faculty: facultyCount,
        active_sessions: activeSessionsCount,
      },
      blockingReasons,
      safeToDelete: coursesCount === 0 && subjectsCount === 0 && studentsCount === 0 && facultyCount === 0,
      safeToArchive: activeSessionsCount === 0 && coursesCount === 0 && studentsCount === 0 && facultyCount === 0,
      recommendedAction: blockingReasons.length > 0 ? 'reassign_before_archive' : 'delete',
    };
  }

  if (type === 'course') {
    const course = await Course.findById(resourceId).lean();
    if (!course) return { found: false };
    const dept = await Department.findById(course.department_id).lean();
    if (!tenant.isSuperAdmin && tenant.collegeId && (!dept || dept.college_id.toString() !== tenant.collegeId)) {
      return { found: true, forbidden: true };
    }
    const [sectionsCount, activeSectionsCount, subjectsCount, studentsCount] = await Promise.all([
      Section.countDocuments({ course_id: resourceId }),
      Section.countDocuments({ course_id: resourceId, status: { $ne: 'archived' } }),
      Subject.countDocuments({ course_id: resourceId }),
      User.countDocuments(buildTenantUserFilter(tenant, { course: course.code, role: 'student', account_status: { $ne: 'archived' } })),
    ]);

    const blockingReasons = [];
    if (sectionsCount > 0) blockingReasons.push(`${sectionsCount} section(s)`);
    if (subjectsCount > 0) blockingReasons.push(`${subjectsCount} subject(s)`);
    if (studentsCount > 0) blockingReasons.push(`${studentsCount} enrolled student(s)`);

    return {
      found: true,
      resourceType: 'course',
      resourceLabel: `${course.code} — ${course.name}`,
      summary: { sections: sectionsCount, active_sections: activeSectionsCount, subjects: subjectsCount, students: studentsCount },
      blockingReasons,
      safeToDelete: sectionsCount === 0 && subjectsCount === 0 && studentsCount === 0,
      safeToArchive: studentsCount === 0 && activeSectionsCount === 0,
      recommendedAction: blockingReasons.length > 0 ? 'archive' : 'delete',
    };
  }

  if (type === 'subject') {
    const subject = await Subject.findById(resourceId).lean();
    if (!subject) return { found: false };
    if (!tenant.isSuperAdmin && tenant.collegeId && subject.college_id.toString() !== tenant.collegeId) {
      return { found: true, forbidden: true };
    }
    const collegeIdStr = subject.college_id.toString();
    const subjectIdStr = subject._id.toString();
    const [timetableCount, sessionsCount, attendanceCount] = await Promise.all([
      Timetable.countDocuments({
        college_id: collegeIdStr,
        status: { $ne: 'archived' },
        $or: [
          { subject_id: subjectIdStr },
          { subject_id: { $in: [null, ''] }, subject: subject.name },
          { subject_id: { $exists: false }, subject: subject.name },
        ],
      }),
      Session.countDocuments({ college_id: collegeIdStr, subject: subject.name }),
      Attendance.countDocuments({ college_id: collegeIdStr, subject: subject.name }),
    ]);

    const blockingReasons = [];
    if (timetableCount > 0) blockingReasons.push(`${timetableCount} timetable slot(s)`);
    if (sessionsCount > 0) blockingReasons.push(`${sessionsCount} session(s)`);
    if (attendanceCount > 0) blockingReasons.push(`${attendanceCount} historical attendance record(s)`);

    return {
      found: true,
      resourceType: 'subject',
      resourceLabel: `${subject.code} — ${subject.name}`,
      summary: { timetable_slots: timetableCount, sessions: sessionsCount, attendance_records: attendanceCount },
      blockingReasons,
      safeToDelete: sessionsCount === 0 && attendanceCount === 0 && timetableCount === 0,
      safeToArchive: true,
      recommendedAction: (sessionsCount + attendanceCount) > 0 ? 'archive' : 'delete',
    };
  }

  if (type === 'section') {
    const section = await Section.findById(resourceId).lean();
    if (!section) return { found: false };
    const course = await Course.findById(section.course_id).lean();
    const dept = course ? await Department.findById(course.department_id).lean() : null;
    if (!tenant.isSuperAdmin && tenant.collegeId && (!dept || dept.college_id.toString() !== tenant.collegeId)) {
      return { found: true, forbidden: true };
    }
    const [studentsCount, sessionsCount] = await Promise.all([
      User.countDocuments(buildTenantUserFilter(tenant, {
        role: 'student',
        section: section.name,
        semester: String(section.semester),
        account_status: { $ne: 'archived' },
      })),
      Session.countDocuments({
        ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}),
        section: section.name,
        semester: String(section.semester),
      }),
    ]);

    const blockingReasons = [];
    if (studentsCount > 0) blockingReasons.push(`${studentsCount} active student(s)`);
    if (sessionsCount > 0) blockingReasons.push(`${sessionsCount} attendance session(s)`);

    return {
      found: true,
      resourceType: 'section',
      resourceLabel: `Section ${section.name} (Sem ${section.semester})`,
      summary: { students: studentsCount, sessions: sessionsCount },
      blockingReasons,
      safeToDelete: studentsCount === 0 && sessionsCount === 0,
      safeToArchive: studentsCount === 0,
      recommendedAction: sessionsCount > 0 ? 'archive' : 'delete',
    };
  }

  if (type === 'academic_year') {
    const year = await AcademicYear.findById(resourceId).lean();
    if (!year) return { found: false };
    if (!tenant.isSuperAdmin && tenant.collegeId && year.college_id.toString() !== tenant.collegeId) {
      return { found: true, forbidden: true };
    }
    const [sectionsCount, sessionsCount] = await Promise.all([
      Section.countDocuments({ academic_year: year.name }),
      Session.countDocuments({ ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}), academic_year: year.name }),
    ]);
    return {
      found: true,
      resourceType: 'academic_year',
      resourceLabel: year.name,
      summary: { sections: sectionsCount, sessions: sessionsCount },
      blockingReasons: year.status === 'active' ? ['Currently active academic year'] : [],
      safeToDelete: year.status === 'draft' && sectionsCount === 0 && sessionsCount === 0,
      safeToArchive: year.status !== 'active',
      recommendedAction: year.status === 'active' ? 'close_first' : 'archive',
    };
  }

  return { found: false, unsupportedType: true };
}

module.exports = { evaluateDependencies };
