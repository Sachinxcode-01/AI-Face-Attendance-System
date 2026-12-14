const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const crypto = require('crypto');

const User = require('../models/User');
const UserSession = require('../models/UserSession');
const Session = require('../models/Session');
const Attendance = require('../models/Attendance');
const SecurityLog = require('../models/SecurityLog');
const Leave = require('../models/Leave');
const { authenticate, requireRole } = require('../middleware/auth');
const reportInternalError = require('../utils/httpError');
const authService = require('../services/authService');
const auditService = require('../services/auditService');
const { resolveAdminTenant, buildTenantUserFilter, isSameTenant } = require('../utils/tenantScope');
const { ROLE_HIERARCHY } = require('../shared/security/rbac');
const { evaluateDependencies } = require('../modules/admin/dependency.service');
const { emitAdminDomainEvent, initAdminInterconnectionListeners } = require('../modules/admin/interconnection.service');
initAdminInterconnectionListeners();

// Helper: Resolve HOD Department if not provided
const resolveDepartment = async (req) => {
  if (req.userRole && req.userRole.toLowerCase() === 'hod') {
    const user = await User.findOne({ email: req.userEmail });
    return user ? user.department : null;
  }
  return req.query.dept || null;
};

// ─── GET /management/hod/summary ──────────────────────────────────
router.get('/hod/summary', authenticate, requireRole(['hod', 'principal', 'management', 'admin', 'super_admin']), async (req, res) => {
  try {
    const departmentName = await resolveDepartment(req);
    if (!departmentName) {
      return res.status(400).json({ detail: "Department could not be resolved." });
    }

    // Dynamic CSE/ECE database aggregation scoped to caller's institution
    const tenant = await resolveAdminTenant(req);
    const students = await User.find(buildTenantUserFilter(tenant, { department: departmentName, role: 'student' })).select('email');
    const studentEmails = students.map(s => s.email);

    let dbAttendanceRate = 0;
    let dbAtRiskCount = 0;
    let totalAttendance = 0;
    let presentAttendance = 0;

    if (studentEmails.length > 0) {
      // Calculate attendance rate
      const attendanceAgg = await Attendance.aggregate([
        { $match: { student_email: { $in: studentEmails } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } }
          }
        }
      ]);
      if (attendanceAgg.length > 0 && attendanceAgg[0].total > 0) {
        totalAttendance = attendanceAgg[0].total;
        presentAttendance = attendanceAgg[0].present;
        dbAttendanceRate = Math.round((attendanceAgg[0].present / attendanceAgg[0].total) * 1000) / 10;
      }

      // Count at risk
      const riskAgg = await Attendance.aggregate([
        { $match: { student_email: { $in: studentEmails } } },
        {
          $group: {
            _id: '$student_email',
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } }
          }
        },
        {
          $project: {
            rate: { $multiply: [{ $divide: ['$present', '$total'] }, 100] }
          }
        },
        { $match: { rate: { $lt: 75.0 } } },
        { $count: 'count' }
      ]);
      if (riskAgg.length > 0) {
        dbAtRiskCount = riskAgg[0].count;
      }
    }

    const teachers = await User.find(buildTenantUserFilter(tenant, { department: departmentName, role: { $in: ['teacher', 'faculty'] } })).lean();
    const teacherEmails = teachers.map((teacher) => teacher.email);
    const [activeClasses, teacherSessionCounts] = await Promise.all([
      Session.countDocuments({ is_active: true, teacher_id: { $in: teacherEmails } }),
      Session.aggregate([
        { $match: { teacher_id: { $in: teacherEmails } } },
        { $group: { _id: '$teacher_id', conducted: { $sum: 1 } } },
      ]),
    ]);
    const sessionsByTeacher = new Map(teacherSessionCounts.map((row) => [row._id, row.conducted]));
    const facultySessions = teachers.map((teacher) => ({
      name: teacher.full_name,
      subject: teacher.specialization || null,
      scheduled: 0,
      conducted: sessionsByTeacher.get(teacher.email) || 0,
      compliance: null,
    }));

    const trendStart = new Date();
    trendStart.setUTCHours(0, 0, 0, 0);
    trendStart.setUTCDate(trendStart.getUTCDate() - 4);
    const dailyRows = await Attendance.aggregate([
      { $match: { student_email: { $in: studentEmails }, timestamp: { $gte: trendStart } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp' } },
          total: { $sum: 1 },
          present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
        },
      },
    ]);
    const dailyByDate = new Map(dailyRows.map((row) => [row._id, row]));
    const dailyTrend = Array.from({ length: 5 }, (_, index) => {
      const day = new Date(trendStart.getTime() + index * 24 * 60 * 60 * 1000);
      const key = day.toISOString().slice(0, 10);
      const row = dailyByDate.get(key);
      return {
        day: day.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        date: key,
        rate: row ? Math.round((row.present / row.total) * 1000) / 10 : 0,
        total: row?.total || 0,
        present: row?.present || 0,
      };
    });

    res.json({
      department: departmentName,
      attendance_rate: dbAttendanceRate,
      active_classes: activeClasses,
      faculty_sessions: facultySessions,
      daily_trend: dailyTrend,
      at_risk_count: dbAtRiskCount,
      attendance_total: totalAttendance,
      attendance_present: presentAttendance,
      weekly_streak: 0,
    });

  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── GET /management/principal/summary ─────────────────────────────
router.get('/principal/summary', authenticate, requireRole(['principal', 'management', 'admin', 'super_admin']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const studentFilter = buildTenantUserFilter(tenant, { role: 'student' });
    const facultyFilter = buildTenantUserFilter(tenant, { role: { $in: ['teacher', 'faculty'] } });

    const [tenantStudents, tenantFaculty] = await Promise.all([
      User.find(studentFilter, 'email department').lean(),
      User.find(facultyFilter, 'email').lean(),
    ]);
    const totalStudents = tenantStudents.length;
    const totalFaculty = tenantFaculty.length;
    const studentEmails = tenantStudents.map((s) => s.email);
    const facultyEmails = tenantFaculty.map((f) => f.email);

    const attMatch = studentEmails.length > 0 ? { student_email: { $in: studentEmails } } : (tenant.isSuperAdmin && !tenant.collegeId ? {} : { _id: null });
    const sessMatch = facultyEmails.length > 0 ? { is_active: true, teacher_id: { $in: facultyEmails } } : (tenant.isSuperAdmin && !tenant.collegeId ? { is_active: true } : { _id: null });
    const activeClasses = await Session.countDocuments(sessMatch);

    // Overall check-in rate
    let institutionAttendance = 0;
    const allAttendance = await Attendance.aggregate([
      { $match: attMatch },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } }
        }
      }
    ]);
    if (allAttendance.length > 0 && allAttendance[0].total > 0) {
      institutionAttendance = Math.round((allAttendance[0].present / allAttendance[0].total) * 1000) / 10;
    }

    const departmentEmails = new Map();
    for (const student of tenantStudents) {
      if (!student.department) continue;
      const emails = departmentEmails.get(student.department) || [];
      emails.push(student.email);
      departmentEmails.set(student.department, emails);
    }
    const deptComparison = {};
    for (const [department, emails] of departmentEmails) {
      const [summary] = await Attendance.aggregate([
        { $match: { student_email: { $in: emails } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
          },
        },
      ]);
      deptComparison[department] = summary?.total
        ? Math.round((summary.present / summary.total) * 1000) / 10
        : 0;
    }

    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    monthStart.setUTCMonth(monthStart.getUTCMonth() - 4);
    const monthlyRows = await Attendance.aggregate([
      { $match: { ...attMatch, timestamp: { $gte: monthStart } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$timestamp' } },
          total: { $sum: 1 },
          present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
        },
      },
    ]);
    const monthlyById = new Map(monthlyRows.map((row) => [row._id, row]));
    const monthlyGrowth = Array.from({ length: 5 }, (_, index) => {
      const month = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + index, 1));
      const key = month.toISOString().slice(0, 7);
      const row = monthlyById.get(key);
      return {
        month: month.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
        rate: row ? Math.round((row.present / row.total) * 1000) / 10 : 0,
        total: row?.total || 0,
      };
    });

    // Critical Alerts scoped to institution
    const secFilter = tenant.collegeId && !tenant.isSuperAdmin ? { college_id: tenant.collegeId, status: 'Active' } : { status: 'Active' };
    const leaveFilter = studentEmails.length > 0 ? { user_id: { $in: studentEmails }, status: 'Pending' } : (tenant.isSuperAdmin && !tenant.collegeId ? { status: 'Pending' } : { _id: null });
    const [securityLogs, pendingLeaves] = await Promise.all([
      SecurityLog.find(secFilter).sort({ timestamp: -1 }).limit(5).lean(),
      Leave.find(leaveFilter).sort({ created_at: -1 }).limit(5).lean(),
    ]);
    const criticalAlerts = [];
    for (const log of securityLogs) {
      criticalAlerts.push({
        id: log._id.toString(),
        level: 'Critical',
        title: 'Security alert',
        detail: log.location,
        time: log.timestamp?.toISOString() || null,
      });
    }
    for (const leave of pendingLeaves) {
      criticalAlerts.push({
        id: leave._id.toString(),
        level: 'Warning',
        title: 'Pending leave request',
        detail: leave.user_id,
        time: leave.created_at?.toISOString() || null,
      });
    }

    res.json({
      total_students: totalStudents,
      total_faculty: totalFaculty,
      active_classes: activeClasses,
      institution_attendance: institutionAttendance,
      monthly_growth: monthlyGrowth,
      department_comparison: deptComparison,
      critical_alerts: criticalAlerts
    });

  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── GET /management/health-score ─────────────────────────────────
router.get('/health-score', authenticate, requireRole(['principal', 'management', 'admin', 'super_admin']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const [students, teachers] = await Promise.all([
      User.find(buildTenantUserFilter(tenant, { role: 'student' }), 'email department').lean(),
      User.find(buildTenantUserFilter(tenant, { role: { $in: ['teacher', 'faculty'] } }), 'email').lean(),
    ]);
    const studentEmails = students.map((s) => s.email);
    const teacherEmails = teachers.map((t) => t.email);
    const attMatch = studentEmails.length > 0 ? { student_email: { $in: studentEmails } } : (tenant.isSuperAdmin && !tenant.collegeId ? {} : { _id: null });
    const leaveScope = studentEmails.length > 0 ? { user_id: { $in: studentEmails } } : (tenant.isSuperAdmin && !tenant.collegeId ? {} : { _id: null });
    const secScope = tenant.collegeId && !tenant.isSuperAdmin ? { college_id: tenant.collegeId, status: 'Active' } : { status: 'Active' };

    // Aggregated Health Score
    // Attendance rate (50%)
    let attScore = 0;
    const allAttendance = await Attendance.aggregate([
      { $match: attMatch },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } }
        }
      }
    ]);
    if (allAttendance.length > 0 && allAttendance[0].total > 0) {
      attScore = (allAttendance[0].present / allAttendance[0].total) * 100;
    }

    // Security (20%) - derived from absence of security alerts (e.g. 100 - intruder count)
    const securityLogsCount = await SecurityLog.countDocuments(secScope);
    const securityScore = Math.max(100 - (securityLogsCount * 2), 60);

    // Leave compliance counts only requests that have reached a decision.
    const leavesTotal = await Leave.countDocuments(leaveScope);
    const leavesResolved = await Leave.countDocuments({ ...leaveScope, status: { $in: ['Approved', 'Rejected'] } });
    const leaveComplianceScore = leavesTotal > 0 ? (leavesResolved / leavesTotal) * 100 : 0;

    const engagedTeachers = teacherEmails.length
      ? await Session.distinct('teacher_id', { teacher_id: { $in: teacherEmails } })
      : [];
    const facultyEngagementScore = teacherEmails.length
      ? (engagedTeachers.length / teacherEmails.length) * 100
      : 0;

    const hasHealthData = allAttendance[0]?.total > 0 || leavesTotal > 0 || teacherEmails.length > 0 || securityLogsCount > 0;
    const healthScore = hasHealthData ? Math.round((
      (attScore * 0.5) +
      (securityScore * 0.2) +
      (leaveComplianceScore * 0.15) +
      (facultyEngagementScore * 0.15)
    ) * 10) / 10 : 0;

    const emailsByDepartment = new Map();
    for (const student of students) {
      if (!student.department) continue;
      const emails = emailsByDepartment.get(student.department) || [];
      emails.push(student.email);
      emailsByDepartment.set(student.department, emails);
    }
    const departmentRankings = [];
    for (const [department, emails] of emailsByDepartment) {
      const [summary] = await Attendance.aggregate([
        { $match: { student_email: { $in: emails } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
          },
        },
      ]);
      departmentRankings.push({
        department,
        rate: summary?.total ? Math.round((summary.present / summary.total) * 1000) / 10 : 0,
        change: null,
      });
    }
    departmentRankings.sort((a, b) => b.rate - a.rate);
    departmentRankings.forEach((department, index) => { department.rank = index + 1; });
    const facultyCompliance = [];

    res.json({
      health_score: healthScore,
      breakdown: {
        attendance: { weight: 50, score: Math.round(attScore * 10) / 10 },
        security: { weight: 20, score: Math.round(securityScore * 10) / 10 },
        leave_compliance: { weight: 15, score: Math.round(leaveComplianceScore * 10) / 10 },
        faculty_engagement: { weight: 15, score: Math.round(facultyEngagementScore * 10) / 10 }
      },
      department_rankings: departmentRankings,
      faculty_compliance: facultyCompliance
    });

  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── GET /management/risk/critical ──────────────────────────────────
router.get('/risk/critical', authenticate, requireRole(['hod', 'principal', 'management', 'admin', 'super_admin']), async (req, res) => {
  try {
    const departmentName = await resolveDepartment(req);
    if (req.userRole?.toLowerCase() === 'hod' && !departmentName) {
      return res.status(400).json({ detail: 'Department could not be resolved.' });
    }

    // Fetch department students scoped to caller's institution
    const tenant = await resolveAdminTenant(req);
    const extraFilter = { role: 'student' };
    if (departmentName && req.userRole && req.userRole.toLowerCase() === 'hod') {
      extraFilter.department = departmentName;
    }

    const students = await User.find(buildTenantUserFilter(tenant, extraFilter), 'email full_name student_id usn').lean();
    const studentEmails = students.map(s => s.email);

    const below_75 = [];
    const below_60 = [];
    const long_absences = [];
    const [attendanceData = { counts: [], recent: [] }] = studentEmails.length
      ? await Attendance.aggregate([
        { $match: { student_email: { $in: studentEmails } } },
        {
          $facet: {
            counts: [
              {
                $group: {
                  _id: '$student_email',
                  total: { $sum: 1 },
                  present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
                },
              },
            ],
            recent: [
              {
                $setWindowFields: {
                  partitionBy: '$student_email',
                  sortBy: { timestamp: -1 },
                  output: { position: { $documentNumber: {} } },
                },
              },
              { $match: { position: { $lte: 5 } } },
              { $sort: { student_email: 1, timestamp: -1 } },
              {
                $group: {
                  _id: '$student_email',
                  logs: { $push: { status: '$status', timestamp: '$timestamp' } },
                },
              },
            ],
          },
        },
      ])
      : [];
    const countsByEmail = new Map(attendanceData.counts.map((row) => [row._id, row]));
    const recentByEmail = new Map(attendanceData.recent.map((row) => [row._id, row.logs]));

    for (const student of students) {
      const attendance = countsByEmail.get(student.email);
      const totalSessions = attendance?.total || 0;
      if (!totalSessions) continue;

      const presentSessions = attendance.present || 0;
      const rate = Math.round((presentSessions / totalSessions) * 1000) / 10;
      const absences = totalSessions - presentSessions;

      const studentItem = {
        student_id: student.student_id || student.usn || "N/A",
        name: student.full_name,
        email: student.email,
        attendance: rate,
        absences,
        risk: rate < 60 ? "Critical" : "High"
      };

      if (rate < 60) {
        below_60.push(studentItem);
      } else if (rate < 75) {
        below_75.push(studentItem);
      }

      const lastLogs = recentByEmail.get(student.email) || [];
      let consecutive_absences = 0;
      for (const log of lastLogs) {
        if (log.status !== 'Present') {
          consecutive_absences++;
        } else {
          break;
        }
      }
      if (consecutive_absences >= 3) {
        long_absences.push({
          student_id: student.student_id || student.usn || "N/A",
          name: student.full_name,
          consecutive_days: consecutive_absences,
          last_active: lastLogs[consecutive_absences]?.timestamp?.toISOString().split('T')[0] || null,
          risk: "Critical"
        });
      }
    }

    res.json({
      below_75,
      below_60,
      long_absences
    });

  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

const usersModule = require('../modules/users');

// ─── GET /management/users ────────────────────────────────────────
router.get('/users', authenticate, requireRole(['admin', 'super_admin', 'hod', 'management', 'principal']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const queryParams = { ...req.query };
    if (req.userRole?.toLowerCase() === 'hod') {
      const staff = await User.findOne({ email: req.userEmail }, 'department').lean();
      if (!staff?.department) return res.status(403).json({ detail: 'HOD department is not configured.' });
      queryParams.department = staff.department;
    }
    if (req.query.college !== undefined && tenant.isSuperAdmin) {
      if (typeof req.query.college !== 'string') return res.status(400).json({ detail: 'Invalid college filter.' });
    }
    const result = await usersModule.listUsers({ tenant, callerRole: req.userRole, queryParams });
    res.json(result);
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── POST /management/users (Create Student / Faculty / Staff / Admin) ─
router.post('/users', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.createUser({
      body: req.body,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── PUT /management/users/:id (Update Profile / Assignment) ───────
router.put('/users/:id', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    if (req.body?.assigned_subjects !== undefined || req.body?.assigned_sections !== undefined) {
      return res.status(400).json({ detail: 'Faculty subject and section assignments must use the dedicated /teachers/:id/assign endpoint.' });
    }
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.updateUserProfile({
      id: req.params.id,
      body: req.body,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      strictProfileSeparation: false,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── DELETE /management/users/:id (Dependency-Gated Safe Deletion) ─
router.delete('/users/:id', authenticate, requireRole(['admin', 'super_admin', 'principal']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid user ID.' });

    const tenant = await resolveAdminTenant(req);
    const userToDelete = await User.findById(id).lean();
    if (!userToDelete) return res.status(404).json({ detail: 'User not found.' });
    if (!isSameTenant(tenant, userToDelete)) {
      return res.status(403).json({ detail: 'Forbidden: Cross-institution user deletion denied.' });
    }
    if (userToDelete.email.toLowerCase() === (req.userEmail || '').toLowerCase()) {
      return res.status(400).json({ detail: 'Self-deletion is not permitted.' });
    }
    const hier = usersModule.assertHierarchyAllowed(req.userRole, userToDelete.role, true);
    if (!hier.ok) return res.status(403).json({ detail: 'Forbidden: Cannot delete a user with equal or higher role.' });

    const deps = await usersModule.inspectUserDependencies(id, tenant);
    if (deps.found && !deps.safeToDelete) {
      return res.status(409).json({
        detail: `Cannot permanently delete ${userToDelete.email}: protected dependencies exist (${deps.blockingReasons.join(', ')}). Archive this account instead.`,
        dependencies: deps.summary,
        blockingReasons: deps.blockingReasons,
      });
    }

    await User.findByIdAndDelete(id);
    await UserSession.deleteMany({ userId: userToDelete.email.toLowerCase() });
    await auditService.log('USER_DELETED', req.userEmail, req.userRole, {
      target_email: userToDelete.email,
      target_role: userToDelete.role,
      college_id: tenant.collegeId || null,
    }, req.ip, { module: 'ADMIN', entityId: id, collegeId: tenant.collegeId || null });

    res.json({
      success: true,
      message: `User ${userToDelete.email} removed successfully.`,
      deleted_id: id,
    });
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── DELETE /management/users/:id/biometrics (Right to Erasure / GDPR Art. 17) ──
router.delete('/users/:id/biometrics', authenticate, requireRole(['admin', 'super_admin', 'principal', 'student']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: "Invalid user ID." });
    }

    const tenant = await resolveAdminTenant(req);
    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ detail: "User not found." });
    }
    if (!isSameTenant(tenant, targetUser)) {
      return res.status(403).json({ detail: "Forbidden: Cross-institution user modification denied." });
    }

    if (req.userRole === 'student' && targetUser.email.toLowerCase() !== (req.userEmail || '').toLowerCase()) {
      return res.status(403).json({ detail: "Forbidden: Students can only erase their own biometric data." });
    }

    const BiometricProfile = require('../models/BiometricProfile');
    await BiometricProfile.deleteMany({ user_email: targetUser.email.toLowerCase().trim() });

    targetUser.biometric_registered = false;
    await targetUser.save();

    await UserSession.deleteMany({ userId: targetUser.email.toLowerCase().trim() });

    await auditService.log('BIOMETRIC_ERASED', req.userEmail, req.userRole, {
      target_email: targetUser.email,
      college_id: tenant.collegeId || targetUser.college_id || null,
    }, req.ip, { module: 'GOVERNANCE', entityId: id, collegeId: tenant.collegeId || targetUser.college_id || null });

    res.json({
      success: true,
      message: `Biometric embeddings and active sessions for ${targetUser.email} permanently erased.`,
      user_id: id,
      erasure_timestamp: new Date().toISOString()
    });
  } catch (error) {
    reportInternalError(res, error, 'Management:BiometricsPurge');
  }
});

// ─── POST /management/users/bulk (Bulk Roster Import via Shared Import Service) ─
router.post('/users/bulk', authenticate, requireRole(['admin', 'super_admin', 'principal']), async (req, res) => {
  try {
    const { users, csv_text, column_map, default_role, send_invites } = req.body || {};
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.confirmImport({
      users,
      csvText: csv_text,
      columnMap: column_map,
      defaultRole: default_role || 'student',
      issueInvites: Boolean(send_invites),
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// Override promotion commit to enforce the exact same active account-status eligibility rule as preview.
router.post('/students/promote', authenticate, requireRole(['admin', 'super_admin', 'principal']), async (req, res) => {
  try {
    const { student_ids, target_semester, target_section, target_academic_year, archive_graduated } = req.body || {};
    if (!Array.isArray(student_ids) || student_ids.length === 0) {
      return res.status(400).json({ detail: 'student_ids array is required.' });
    }
    const validIds = student_ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length === 0) return res.status(400).json({ detail: 'No valid student IDs provided.' });

    const update = {};
    if (target_semester !== undefined) update.semester = String(target_semester).trim();
    if (target_section !== undefined) update.section = String(target_section).trim();
    if (target_academic_year !== undefined) update.academic_year = String(target_academic_year).trim();
    if (archive_graduated) update.account_status = 'archived';
    if (Object.keys(update).length === 0) {
      return res.status(400).json({ detail: 'No promotion updates specified.' });
    }

    const tenant = await resolveAdminTenant(req);
    const baseFilter = buildTenantUserFilter(tenant, { _id: { $in: validIds }, role: 'student' });
    const candidates = await User.find(baseFilter, 'email full_name student_id account_status').lean();
    const eligibleIds = [];
    const skipped = [];
    for (const s of candidates) {
      if ((s.account_status || 'active') === 'active') {
        eligibleIds.push(s._id);
      } else {
        skipped.push({
          id: s._id.toString(),
          email: s.email,
          full_name: s.full_name,
          student_id: s.student_id || '',
          account_status: s.account_status || 'unknown',
          reason: `Account is ${s.account_status}`,
        });
      }
    }

    const result = eligibleIds.length > 0
      ? await User.updateMany({ ...baseFilter, _id: { $in: eligibleIds } }, { $set: update, $inc: { version: 1 } })
      : { matchedCount: 0, modifiedCount: 0 };

    await auditService.log('STUDENTS_PROMOTED', req.userEmail, req.userRole, {
      matched: result.matchedCount,
      modified: result.modifiedCount,
      skipped_count: skipped.length,
      update,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ACADEMIC', collegeId: tenant.collegeId });

    res.json({
      success: true,
      modified_count: result.modifiedCount,
      skipped_count: skipped.length,
      skipped,
    });
  } catch (error) {
    reportInternalError(res, error, 'Management:PromoteStudents');
  }
});

// Mount Student Enrolment & Academic Progression v1 sub-router
router.use('/enrolment', require('../api/v1/admin/enrolment'));

// Mount Faculty Assignment & Workload v1 sub-router
router.use('/faculty', require('../api/v1/admin/faculty'));

// Mount Intelligent Timetable & Scheduling v1 sub-router
router.use('/timetable', require('../api/v1/admin/timetable'));

// Mount Enterprise Attendance Command Centre v1 sub-router
router.use('/attendance-center', require('../api/v1/admin/attendance'));
router.use('/attendance-governance', require('../api/v1/admin/attendance/governance.routes'));

// Mount extended Admin Operations sub-router
const adminOperationsRouter = require('./adminOperations');
router.use('/', adminOperationsRouter);

module.exports = router;
