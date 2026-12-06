'use strict';

const { z } = require('zod');
const mongoose = require('mongoose');
const teacherService = require('../../../services/teacherService');
const { getStudentAttendanceSummary } = require('../../../services/studentAttendanceService');
const { getAuthorizedWards } = require('../../../services/guardianService');
const Timetable = require('../../../models/Timetable');

function registerAcademicTools(registry) {
  registry.register({
    name: 'get_today_timetable',
    description: 'Get today’s scheduled classes for a student, ward, or teacher.',
    allowedRoles: ['student', 'parent', 'teacher', 'hod', 'admin'],
    requiresWardAuth: true,
    schema: z.object({
      studentEmail: z.string().email().optional(),
    }),
    async execute(args, authCtx) {
      const role = String(authCtx.userRole || 'student').toLowerCase();
      if (role === 'teacher') {
        if (mongoose.connection.readyState !== 1) return { available: false, classes: [] };
        const dash = await teacherService.getTeacherDashboard(authCtx.userEmail).catch(() => null);
        return {
          available: Boolean(dash),
          classes: dash?.today_schedule || [],
          completed: dash?.completed_lectures_today || 0,
          upcoming: dash?.upcoming_lectures_today || 0,
          cancelled: dash?.cancelled_lectures_today || 0,
        };
      }

      let email = authCtx.userEmail.toLowerCase();
      if (role === 'parent') {
        const wards = await getAuthorizedWards(authCtx.userEmail);
        if (!wards.length) return { available: false, classes: [] };
        email = (args.studentEmail || authCtx.selectedWardEmail || wards[0].email).toLowerCase();
      }
      const summary = await getStudentAttendanceSummary(email).catch(() => null);
      return {
        available: Boolean(summary),
        classes: summary?.today_classes || [],
        upcoming: summary?.upcoming_classes || [],
      };
    },
  });

  registry.register({
    name: 'get_teacher_classroom_summary',
    description: 'Retrieve teacher’s assigned classes, today’s lectures, at-risk students, and monthly comparison.',
    allowedRoles: ['teacher', 'hod', 'admin'],
    schema: z.object({
      targetPercentage: z.number().min(1).max(100).optional(),
    }),
    async execute(args, authCtx) {
      if (mongoose.connection.readyState !== 1) {
        return { available: false, reason: 'Database unavailable.' };
      }
      const [dash, analyticsData] = await Promise.all([
        teacherService.getTeacherDashboard(authCtx.userEmail).catch(() => null),
        teacherService
          .getTeacherAnalyticsAndRisk(
            authCtx.userEmail,
            args.targetPercentage ? { targetPercentage: args.targetPercentage } : {}
          )
          .catch(() => null),
      ]);
      if (!dash) return { available: false, reason: 'Teacher dashboard data unavailable.' };

      const target = args.targetPercentage ?? dash.academic_info?.min_percentage ?? 75;
      const riskStudents = analyticsData?.risk_students || [];
      const belowTarget = riskStudents.filter((s) => s.conducted > 0 && s.attendance_rate < target);
      const consecutiveAbsences = riskStudents.filter((s) => s.consecutive_absences >= 3);

      return {
        available: true,
        department: dash.department,
        semester: dash.academic_info?.semester,
        activeSessions: dash.active_sessions,
        totalSessions: dash.total_sessions,
        totalAssignedStudents: dash.total_assigned_students,
        overallAttendanceRate: dash.overall_attendance_rate,
        policyMinPercentage: dash.academic_info?.min_percentage ?? 75,
        attendanceToday: dash.attendance_today,
        completedToday: dash.completed_lectures_today,
        upcomingToday: dash.upcoming_lectures_today,
        cancelledToday: dash.cancelled_lectures_today,
        pendingLeaves: dash.pending_leaves,
        pendingDisputes: dash.pending_disputes,
        unreadNotifications: dash.unread_notifications,
        todaySchedule: dash.today_schedule || [],
        subjectWise: dash.subject_wise_attendance || [],
        monthComparison: analyticsData?.month_comparison || null,
        belowTargetCount: belowTarget.length,
        belowTargetSample: belowTarget.slice(0, 10),
        consecutiveAbsencesCount: consecutiveAbsences.length,
        consecutiveAbsencesSample: consecutiveAbsences.slice(0, 6),
      };
    },
  });

  registry.register({
    name: 'get_academic_structure',
    description: 'Read authoritative institutional campuses, departments, programmes, active terms, and published holidays.',
    allowedRoles: ['student', 'parent', 'teacher', 'hod', 'principal', 'management', 'admin'],
    schema: z.object({}),
    async execute(_args, authCtx) {
      if (mongoose.connection.readyState !== 1) return { available: false };
      const User = require('../../../models/User');
      const Campus = require('../../../models/Campus');
      const Department = require('../../../models/Department');
      const Course = require('../../../models/Course');
      const AcademicYear = require('../../../models/AcademicYear');
      const AcademicTerm = require('../../../models/AcademicTerm');
      const Holiday = require('../../../models/Holiday');

      const caller = await User.findOne({ email: authCtx.userEmail.toLowerCase() }, 'college_id').lean();
      if (!caller?.college_id) return { available: false, reason: 'Institution scope unavailable.' };
      const cid = caller.college_id;

      const depts = await Department.find({ college_id: cid, status: 'active' }, 'name code').lean();
      const deptIds = depts.map((d) => d._id);
      const [campuses, programmes, years, terms, holidays] = await Promise.all([
        Campus.find({ college_id: cid, status: 'active' }, 'name code timezone').lean(),
        deptIds.length ? Course.find({ department_id: { $in: deptIds }, status: 'active' }, 'name code total_semesters').lean() : [],
        AcademicYear.find({ college_id: cid, status: { $in: ['active', 'scheduled'] } }, 'name status start_date end_date').lean(),
        AcademicTerm.find({ college_id: cid, status: 'active' }, 'name term_number academic_year start_date end_date').lean(),
        Holiday.find({ college_id: cid.toString(), status: { $ne: 'archived' } }, 'title date').sort({ date: 1 }).limit(15).lean(),
      ]);

      return { available: true, campuses, departments: depts, programmes, years, active_terms: terms, upcoming_holidays: holidays };
    },
  });

  registry.register({
    name: 'get_student_enrolment_status',
    description: 'Read authoritative student academic enrolment, registered subjects, section assignment, holds, and progression history (read-only).',
    allowedRoles: ['student', 'parent', 'teacher', 'hod', 'principal', 'management', 'admin'],
    requiresWardAuth: true,
    schema: z.object({
      studentEmail: z.string().email().optional(),
    }),
    async execute(args, authCtx) {
      if (mongoose.connection.readyState !== 1) return { available: false };
      const User = require('../../../models/User');
      const AcademicEnrolment = require('../../../models/AcademicEnrolment');
      const SubjectRegistration = require('../../../models/SubjectRegistration');
      const AcademicHold = require('../../../models/AcademicHold');
      const Course = require('../../../models/Course');
      const Section = require('../../../models/Section');

      const role = String(authCtx.userRole || 'student').toLowerCase();
      let targetEmail = authCtx.userEmail.toLowerCase();
      if (role === 'parent') {
        const wards = await getAuthorizedWards(authCtx.userEmail);
        if (!wards.length) return { available: false, reason: 'No authorised ward linked.' };
        targetEmail = (args.studentEmail || authCtx.selectedWardEmail || wards[0].email).toLowerCase();
      } else if (['admin', 'hod', 'principal', 'management', 'teacher'].includes(role) && args.studentEmail) {
        targetEmail = args.studentEmail.toLowerCase();
      }

      const student = await User.findOne({ email: targetEmail, role: 'student' }, '_id email full_name college_id department course semester section academic_year roll_number').lean();
      if (!student) return { available: false, reason: 'Student record not found.' };

      if (role !== 'student' && role !== 'parent') {
        const caller = await User.findOne({ email: authCtx.userEmail.toLowerCase() }, 'college_id').lean();
        if (caller?.college_id && student.college_id && String(caller.college_id) !== String(student.college_id)) {
          return { available: false, reason: 'Cross-institution access denied.' };
        }
      }

      const [enrolments, activeHolds] = await Promise.all([
        AcademicEnrolment.find({ student_user_id: student._id }).sort({ semester_number: -1, created_at: -1 }).lean(),
        AcademicHold.find({ student_user_id: student._id, status: 'active' }, 'category reason blocked_operations').lean(),
      ]);
      const activeEnr = enrolments.find((e) => e.status === 'active') || null;
      const [regs, prog, sec] = await Promise.all([
        activeEnr ? SubjectRegistration.find({ enrolment_id: activeEnr._id, status: 'active' }, 'subject_name subject_code registration_category').lean() : [],
        activeEnr?.programme_id ? Course.findById(activeEnr.programme_id, 'name code').lean() : null,
        activeEnr?.section_id ? Section.findById(activeEnr.section_id, 'name').lean() : null,
      ]);

      return {
        available: true,
        student: { email: student.email, full_name: student.full_name, roll_number: activeEnr?.roll_number || student.roll_number || null },
        current_enrolment: activeEnr ? {
          semester: activeEnr.semester_number,
          academic_year: activeEnr.academic_year,
          programme: prog?.name || student.course || null,
          section: sec?.name || student.section || null,
          status: activeEnr.status,
        } : { semester: student.semester, section: student.section, programme: student.course, status: 'legacy_snapshot' },
        registered_subjects: regs,
        active_holds: activeHolds,
        enrolment_history_count: enrolments.length,
      };
    },
  });

  registry.register({
    name: 'get_faculty_workload_summary',
    description: 'Read authorised faculty teaching assignments, scheduled workload hours, and active substitutions (read-only).',
    allowedRoles: ['teacher', 'hod', 'principal', 'management', 'admin'],
    schema: z.object({
      facultyEmail: z.string().email().optional(),
    }),
    async execute(args, authCtx) {
      if (mongoose.connection.readyState !== 1) return { available: false };
      const User = require('../../../models/User');
      const FacultyTeachingAssignment = require('../../../models/FacultyTeachingAssignment');
      const FacultySubstitution = require('../../../models/FacultySubstitution');
      const { calculateFacultyWorkload } = require('../../faculty/faculty.workload');
      const { resolveAdminTenant, isSameTenant } = require('../../../utils/tenantScope');

      const role = String(authCtx.userRole || 'teacher').toLowerCase();
      const callerTenant = authCtx.tenant || await resolveAdminTenant({
        userEmail: authCtx.userEmail,
        userRole: role,
      });
      if (!callerTenant?.collegeId) {
        return { available: false, reason: 'Verified institution scope is required.' };
      }

      let targetEmail = authCtx.userEmail.toLowerCase();
      if (['hod', 'principal', 'management', 'admin'].includes(role) && args.facultyEmail) {
        targetEmail = args.facultyEmail.toLowerCase();
      }

      const fac = await User.findOne({ email: targetEmail, role: { $in: ['teacher', 'hod'] } }, '_id email full_name college_id college department').lean();
      if (!fac) return { available: false, reason: 'Faculty member not found.' };

        const tenant = {
          isSuperAdmin: false,
          collegeId: callerTenant.collegeId,
          collegeName: callerTenant.collegeName || null,
          collegeDoc: callerTenant.collegeDoc || null,
        };
        if (!isSameTenant(tenant, fac)) {
          return { available: false, reason: 'Cross-institution access denied.' };
        }

        const [assigns, subs, wlRes] = await Promise.all([
          FacultyTeachingAssignment.find({ college_id: callerTenant.collegeId, faculty_user_id: fac._id, status: 'active' }, 'subject_name section_name responsibility weekly_hours').lean(),
          FacultySubstitution.find({ college_id: callerTenant.collegeId, substitute_faculty_id: fac._id, status: { $in: ['approved', 'scheduled', 'active'] } }, 'subject_name substitute_date start_time end_time').lean(),
          calculateFacultyWorkload(tenant, fac._id.toString()).catch(() => null),
        ]);

        return {
          available: true,
          faculty: { email: fac.email, full_name: fac.full_name, department: fac.department || null },
          active_assignments: assigns,
          active_substitutions: subs,
          workload: wlRes?.status === 200 ? wlRes.body.workload : null,
        };
      },
    });

  registry.register({
    name: 'get_timetable_schedule_intelligence',
    description: 'Query authoritative published timetable versions, upcoming/rescheduled/cancelled occurrences, classroom availability, and schedule conflicts (read-only).',
    allowedRoles: ['student', 'parent', 'teacher', 'hod', 'principal', 'management', 'admin'],
    schema: z.object({
      date: z.string().optional(),
      day: z.string().optional(),
      includeConflicts: z.boolean().optional(),
    }),
    async execute(args, authCtx) {
      if (mongoose.connection.readyState !== 1) return { available: false };
      const User = require('../../../models/User');
      const ScheduledOccurrence = require('../../../models/ScheduledOccurrence');
      const Classroom = require('../../../models/Classroom');
      const ttModule = require('../../timetable');

      const caller = await User.findOne({ email: authCtx.userEmail.toLowerCase() }, 'college_id department semester section').lean();
      if (!caller?.college_id) return { available: false, reason: 'Institution scope unavailable.' };

      const targetDate = args.date || new Date().toISOString().slice(0, 10);
      const role = String(authCtx.userRole || 'student').toLowerCase();
      const occFilter = { college_id: caller.college_id, date: targetDate, status: { $ne: 'archived' } };
      if (role === 'teacher') occFilter.teacher_email = authCtx.userEmail.toLowerCase();

      const [occurrences, rooms] = await Promise.all([
        ScheduledOccurrence.find(occFilter).sort({ start_time: 1 }).limit(30).lean(),
        Classroom.find({ college_id: caller.college_id, availability: 'available' }, 'name room_number category capacity').lean(),
      ]);

      let conflictsSummary = null;
      if (args.includeConflicts && ['hod', 'principal', 'management', 'admin'].includes(role)) {
        const cRes = await ttModule.detectVersionConflicts({ collegeId: caller.college_id }, null, {});
        conflictsSummary = { total_conflicts: cRes.body.total_conflicts, hard_violations: cRes.body.hard_violations };
      }

      return {
        available: true,
        date: targetDate,
        occurrences: occurrences.map((o) => ({
          id: o._id.toString(),
          subject: o.subject,
          time: o.time,
          room: o.room,
          teacher_email: o.teacher_email,
          substitute_faculty: o.substitute_faculty || null,
          status: o.status,
        })),
        available_classrooms_count: rooms.length,
        conflicts_summary: conflictsSummary,
      };
    },
  });
}

module.exports = { registerAcademicTools };
