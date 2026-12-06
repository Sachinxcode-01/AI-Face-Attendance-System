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

// ─── GET /management/users ────────────────────────────────────────
router.get('/users', authenticate, requireRole(['admin', 'super_admin', 'hod', 'management', 'principal']), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const tenant = await resolveAdminTenant(req);
    const query = buildTenantUserFilter(tenant);
    if (req.query.role) {
      if (typeof req.query.role !== 'string') {
        return res.status(400).json({ detail: 'Invalid role filter.' });
      }
      query.role = req.query.role.toLowerCase();
    }
    if (req.query.account_status && typeof req.query.account_status === 'string') {
      query.account_status = req.query.account_status.toLowerCase();
    }
    if (req.userRole?.toLowerCase() === 'hod') {
      const staff = await User.findOne({ email: req.userEmail }, 'department').lean();
      if (!staff?.department) {
        return res.status(403).json({ detail: 'HOD department is not configured.' });
      }
      query.department = staff.department;
    } else if (req.query.department) {
      query.department = req.query.department;
    }

    if (req.query.college !== undefined && tenant.isSuperAdmin) {
      if (typeof req.query.college !== 'string') {
        return res.status(400).json({ detail: 'Invalid college filter.' });
      }
      query.college = req.query.college.trim();
    }

    const searchParam = req.query.q !== undefined ? req.query.q : req.query.search;
    if (searchParam !== undefined) {
      if (typeof searchParam !== 'string') {
        return res.status(400).json({ detail: 'Invalid search query.' });
      }
      const trimmedQ = searchParam.trim();
      if (trimmedQ) {
        const escapedQ = trimmedQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const searchRegex = new RegExp(escapedQ, 'i');
        query.$and = query.$and || [];
        query.$and.push({
          $or: [
            { full_name: searchRegex },
            { email: searchRegex },
            { student_id: searchRegex },
            { usn: searchRegex },
            { roll_number: searchRegex }
          ]
        });
      }
    }

    const total = await User.countDocuments(query);
    const users = await User.find(query)
      .select('email full_name role department semester section course academic_year college college_id student_id usn roll_number employee_id designation phone account_status biometric_registered assigned_subjects assigned_sections created_at')
      .skip(skip)
      .limit(limit)
      .sort({ created_at: -1 })
      .lean();

    const formattedUsers = users.map((user) => ({
      id: user._id.toString(),
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      department: user.department || null,
      semester: user.semester || null,
      section: user.section || null,
      course: user.course || null,
      academic_year: user.academic_year || null,
      college: user.college || null,
      college_id: user.college_id || null,
      student_id: user.student_id || user.usn || user.roll_number || null,
      employee_id: user.employee_id || null,
      designation: user.designation || null,
      phone: user.phone || null,
      account_status: user.account_status || 'active',
      biometric_registered: Boolean(user.biometric_registered),
      assigned_subjects: user.assigned_subjects || [],
      assigned_sections: user.assigned_sections || [],
      created_at: user.created_at,
    }));

    res.json({
      success: true,
      total,
      page,
      limit,
      users: formattedUsers
    });
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── POST /management/users (Create Student / Faculty / Admin) ─────
router.post('/users', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    const {
      email,
      full_name,
      role,
      department,
      semester,
      section,
      college,
      student_id,
      usn,
      roll_number,
      designation,
      phone,
      password
    } = req.body;

    if (typeof email !== 'string' || !email.trim() ||
      typeof full_name !== 'string' || !full_name.trim() ||
      typeof role !== 'string' || !role.trim()) {
      return res.status(400).json({ detail: "Missing or invalid required fields (email, full_name, role must be non-empty strings)." });
    }

    const targetRole = role.trim().toLowerCase();
    if (req.userRole !== 'super_admin' && (targetRole === 'admin' || targetRole === 'super_admin')) {
      return res.status(403).json({ detail: "Forbidden: Cannot assign administrative roles." });
    }

    if (req.userRole?.toLowerCase() === 'hod') {
      const staff = await User.findOne({ email: req.userEmail }, 'department').lean();
      if (!staff?.department) {
        return res.status(403).json({ detail: 'HOD department is not configured.' });
      }
      if (!['student', 'teacher', 'faculty'].includes(targetRole)) {
        return res.status(403).json({ detail: "Forbidden: HOD can only create student or teacher roles." });
      }
      if (department && typeof department === 'string' && department.trim().toLowerCase() !== staff.department.toLowerCase()) {
        return res.status(403).json({ detail: "Forbidden: HOD cannot create users outside their department." });
      }
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ detail: `User with email ${normalizedEmail} already exists.` });
    }

    const rawPassword = (typeof password === 'string' && password.trim()) ? password.trim() : `TempPass@${crypto.randomBytes(6).toString('hex')}`;
    const hashedPassword = await authService.hashPassword(rawPassword);

    const tenant = await resolveAdminTenant(req);
    const resolvedCollege = (!tenant.isSuperAdmin && tenant.collegeName)
      ? tenant.collegeName
      : (typeof college === 'string' ? college.trim() : (tenant.collegeName || ""));
    const resolvedCollegeId = (!tenant.isSuperAdmin && tenant.collegeId)
      ? tenant.collegeId
      : (tenant.collegeId || undefined);

    const newUser = new User({
      email: normalizedEmail,
      full_name: full_name.trim(),
      role: targetRole,
      password: hashedPassword,
      department: typeof department === 'string' ? department.trim() : "",
      semester: semester ? String(semester).trim() : "",
      section: typeof section === 'string' ? section.trim() : "",
      course: typeof req.body.course === 'string' ? req.body.course.trim() : "",
      academic_year: typeof req.body.academic_year === 'string' ? req.body.academic_year.trim() : "",
      college: resolvedCollege,
      college_id: resolvedCollegeId,
      student_id: typeof student_id === 'string' ? student_id.trim() : (typeof usn === 'string' ? usn.trim() : (typeof roll_number === 'string' ? roll_number.trim() : "")),
      usn: typeof usn === 'string' ? usn.trim() : (typeof student_id === 'string' ? student_id.trim() : ""),
      roll_number: typeof roll_number === 'string' ? roll_number.trim() : "",
      employee_id: typeof req.body.employee_id === 'string' ? req.body.employee_id.trim() : "",
      designation: typeof designation === 'string' ? designation.trim() : "",
      phone: typeof phone === 'string' ? phone.trim() : "",
      account_status: 'active',
      setup_completed: Boolean(password)
    });

    try {
      await newUser.save();
    } catch (saveErr) {
      if (saveErr.code === 11000) {
        return res.status(409).json({ detail: `User with email ${normalizedEmail} already exists.` });
      }
      throw saveErr;
    }

    await auditService.log('USER_CREATED', req.userEmail, req.userRole, {
      target_email: normalizedEmail,
      target_role: targetRole,
      college_id: resolvedCollegeId || null,
    }, req.ip, { module: 'ADMIN', entityId: newUser._id.toString(), collegeId: resolvedCollegeId || null });

    const userObj = newUser.toObject();
    delete userObj.password;
    userObj.id = userObj._id.toString();
    delete userObj._id;

    res.status(201).json({
      success: true,
      message: "User created successfully.",
      user: userObj
    });
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── PUT /management/users/:id (Update Student / Faculty / Admin) ───
router.put('/users/:id', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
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

    const callerRank = ROLE_HIERARCHY[req.userRole?.toLowerCase()] || 0;
    const targetRank = ROLE_HIERARCHY[targetUser.role?.toLowerCase()] || 0;
    if (req.userRole !== 'super_admin' && callerRank <= targetRank) {
      return res.status(403).json({ detail: "Forbidden: Cannot modify a user with equal or higher role." });
    }

    if (req.userRole?.toLowerCase() === 'hod') {
      const staff = await User.findOne({ email: req.userEmail }, 'department').lean();
      if (!staff?.department || targetUser.department?.toLowerCase() !== staff.department.toLowerCase()) {
        return res.status(403).json({ detail: "Forbidden: HOD cannot modify users outside their department." });
      }
      if (req.body.department && typeof req.body.department === 'string' && req.body.department.trim().toLowerCase() !== staff.department.toLowerCase()) {
        return res.status(403).json({ detail: "Forbidden: HOD cannot reassign user to another department." });
      }
    }

    const updates = {};
    if (req.body.role !== undefined) {
      if (typeof req.body.role !== 'string' || !req.body.role.trim()) {
        return res.status(400).json({ detail: "Invalid role." });
      }
      const newRole = req.body.role.trim().toLowerCase();
      const newRoleRank = ROLE_HIERARCHY[newRole] || 0;
      if (req.userRole !== 'super_admin' && (callerRank <= newRoleRank || ['admin', 'super_admin'].includes(newRole))) {
        return res.status(403).json({ detail: "Forbidden: Cannot assign equal or higher role." });
      }
      updates.role = newRole;
    }

    const allowedStringFields = [
      'full_name', 'department', 'course', 'section', 'academic_year',
      'student_id', 'usn', 'roll_number', 'employee_id', 'designation', 'phone', 'campus'
    ];
    if (req.userRole === 'super_admin') allowedStringFields.push('college');

    for (const field of allowedStringFields) {
      if (req.body[field] !== undefined) {
        if (typeof req.body[field] !== 'string') {
          return res.status(400).json({ detail: `${field} must be a string.` });
        }
        updates[field] = req.body[field].trim();
      }
    }

    if (req.body.semester !== undefined) {
      updates.semester = String(req.body.semester).trim();
    }
    if (Array.isArray(req.body.assigned_subjects)) {
      updates.assigned_subjects = req.body.assigned_subjects.map((s) => String(s).trim()).filter(Boolean);
    }
    if (Array.isArray(req.body.assigned_sections)) {
      updates.assigned_sections = req.body.assigned_sections.map((s) => String(s).trim()).filter(Boolean);
    }

    if (req.body.password !== undefined) {
      if (typeof req.body.password !== 'string' || req.body.password.length < 6) {
        return res.status(400).json({ detail: "Password must be a string of at least 6 characters." });
      }
      updates.password = await authService.hashPassword(req.body.password);
      await UserSession.deleteMany({ userId: targetUser.email });
    }

    const expectedVersion = req.body.if_version !== undefined ? Number(req.body.if_version) : null;
    if (expectedVersion !== null && Number.isFinite(expectedVersion) && (targetUser.version || 1) !== expectedVersion) {
      return res.status(409).json({
        detail: 'Record was modified by another administrator. Refresh and retry.',
        current_version: targetUser.version || 1,
      });
    }

    const updated = await User.findByIdAndUpdate(
      id,
      { $set: updates, $inc: { version: 1 } },
      { new: true }
    ).select('-password').lean();
    updated.id = updated._id.toString();
    delete updated._id;

    await auditService.log('USER_UPDATED', req.userEmail, req.userRole, {
      target_email: targetUser.email,
      updated_fields: Object.keys(updates).filter((k) => k !== 'password'),
      college_id: tenant.collegeId || targetUser.college_id || null,
    }, req.ip, { module: 'ADMIN', entityId: id, collegeId: tenant.collegeId || targetUser.college_id || null });

    const academicChanged = ['department', 'course', 'semester', 'section', 'academic_year'].some((f) => updates[f] !== undefined && updates[f] !== targetUser[f]);
    if (academicChanged && targetUser.role === 'student') {
      emitAdminDomainEvent('student.transferred', {
        collegeId: tenant.collegeId || targetUser.college_id,
        actorEmail: req.userEmail,
        resourceType: 'student',
        resourceId: id,
        summary: { department: updated.department, course: updated.course, semester: updated.semester, section: updated.section },
        targetEmails: [targetUser.email],
      });
    }
    if (['teacher', 'hod'].includes(targetUser.role) && (updates.department !== undefined || updates.assigned_subjects !== undefined || updates.assigned_sections !== undefined)) {
      emitAdminDomainEvent('teacher.assignment_changed', {
        collegeId: tenant.collegeId || targetUser.college_id,
        actorEmail: req.userEmail,
        resourceType: 'teacher',
        resourceId: id,
        summary: { department: updated.department, assigned_subjects: updated.assigned_subjects, assigned_sections: updated.assigned_sections },
        targetEmails: [targetUser.email],
      });
    }

    res.json({
      success: true,
      message: "User updated successfully.",
      user: updated
    });
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// ─── DELETE /management/users/:id (Remove Student / Faculty / Admin) ─
router.delete('/users/:id', authenticate, requireRole(['admin', 'super_admin', 'principal']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: "Invalid user ID." });
    }

    const tenant = await resolveAdminTenant(req);
    const userToDelete = await User.findById(id).lean();
    if (!userToDelete) {
      return res.status(404).json({ detail: "User not found." });
    }
    if (!isSameTenant(tenant, userToDelete)) {
      return res.status(403).json({ detail: "Forbidden: Cross-institution user deletion denied." });
    }

    if (userToDelete.email.toLowerCase() === (req.userEmail || '').toLowerCase()) {
      return res.status(400).json({ detail: "Self-deletion is not permitted." });
    }

    const callerRank = ROLE_HIERARCHY[req.userRole?.toLowerCase()] || 0;
    const targetRank = ROLE_HIERARCHY[userToDelete.role?.toLowerCase()] || 0;
    if (req.userRole !== 'super_admin' && callerRank <= targetRank) {
      return res.status(403).json({ detail: "Forbidden: Cannot delete a user with equal or higher role." });
    }

    const deps = await evaluateDependencies('user', id, tenant);
    if (deps.found && !deps.safeToDelete) {
      return res.status(409).json({
        detail: `Cannot permanently delete ${userToDelete.email}: historical records exist (${deps.blockingReasons.join(', ')}). Archive this account instead.`,
        dependencies: deps.summary,
        blockingReasons: deps.blockingReasons,
      });
    }

    await User.findByIdAndDelete(id);
    await UserSession.deleteMany({ userId: userToDelete.email });
    await auditService.log('USER_DELETED', req.userEmail, req.userRole, {
      target_email: userToDelete.email,
      target_role: userToDelete.role,
      college_id: tenant.collegeId || null,
    }, req.ip, { module: 'ADMIN', entityId: id, collegeId: tenant.collegeId || null });

    res.json({
      success: true,
      message: `User ${userToDelete.email} removed successfully.`,
      deleted_id: id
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

// ─── POST /management/users/bulk (Bulk Roster Import for College) ──
router.post('/users/bulk', authenticate, requireRole(['admin', 'super_admin', 'principal']), async (req, res) => {
  try {
    const { users, default_college, default_role } = req.body;
    if (!Array.isArray(users) || users.length === 0) {
      return res.status(400).json({ detail: "users array is required and must not be empty." });
    }
    if (users.length > 1000) {
      return res.status(400).json({ detail: "Batch limit exceeded (maximum 1000 records per upload)." });
    }

    const tenant = await resolveAdminTenant(req);
    const incomingEmails = users
      .filter(u => u && typeof u.email === 'string')
      .map(u => u.email.trim().toLowerCase())
      .filter(Boolean);
    const existingUsers = await User.find({ email: { $in: incomingEmails } }, 'email').lean();
    const existingEmailSet = new Set(existingUsers.map(u => u.email));

    const recordsToInsert = [];
    const skipped = [];

    for (const u of users) {
      if (!u || typeof u.email !== 'string' || !u.email.trim() || typeof u.full_name !== 'string' || !u.full_name.trim()) {
        skipped.push({ email: u?.email || 'unknown', reason: 'Missing or invalid email or full_name' });
        continue;
      }
      const email = u.email.trim().toLowerCase();
      const userRole = (typeof u.role === 'string' && u.role.trim() ? u.role.trim() : (typeof default_role === 'string' && default_role.trim() ? default_role.trim() : 'student')).toLowerCase();

      if (req.userRole !== 'super_admin' && (userRole === 'admin' || userRole === 'super_admin')) {
        skipped.push({ email, reason: 'Forbidden to create administrative role' });
        continue;
      }
      if (!tenant.isSuperAdmin && u.college && tenant.collegeName && String(u.college).trim().toLowerCase() !== tenant.collegeName.toLowerCase()) {
        skipped.push({ email, reason: 'Cross-institution import blocked' });
        continue;
      }
      if (existingEmailSet.has(email)) {
        skipped.push({ email, reason: 'User already exists' });
        continue;
      }

      const individualPass = `Welcome@${crypto.randomBytes(6).toString('hex')}`;
      const passHash = await authService.hashPassword(individualPass);
      const resolvedCollege = (!tenant.isSuperAdmin && tenant.collegeName)
        ? tenant.collegeName
        : (typeof u.college === 'string' ? u.college.trim() : (typeof default_college === 'string' ? default_college.trim() : (tenant.collegeName || '')));
      const resolvedCollegeId = (!tenant.isSuperAdmin && tenant.collegeId)
        ? tenant.collegeId
        : (tenant.collegeId || undefined);

      recordsToInsert.push({
        email,
        full_name: u.full_name.trim(),
        role: userRole,
        password: passHash,
        college: resolvedCollege,
        college_id: resolvedCollegeId,
        department: typeof u.department === 'string' ? u.department.trim() : '',
        course: typeof u.course === 'string' ? u.course.trim() : '',
        semester: u.semester ? String(u.semester).trim() : '',
        section: typeof u.section === 'string' ? u.section.trim() : '',
        student_id: typeof u.student_id === 'string' ? u.student_id.trim() : (typeof u.usn === 'string' ? u.usn.trim() : ''),
        usn: typeof u.usn === 'string' ? u.usn.trim() : (typeof u.student_id === 'string' ? u.student_id.trim() : ''),
        roll_number: typeof u.roll_number === 'string' ? u.roll_number.trim() : '',
        employee_id: typeof u.employee_id === 'string' ? u.employee_id.trim() : '',
        designation: typeof u.designation === 'string' ? u.designation.trim() : '',
        phone: typeof u.phone === 'string' ? u.phone.trim() : '',
        account_status: 'active',
        setup_completed: false
      });
      existingEmailSet.add(email);
    }

    let insertedCount = 0;
    if (recordsToInsert.length > 0) {
      try {
        const inserted = await User.insertMany(recordsToInsert, { ordered: false });
        insertedCount = inserted.length;
      } catch (insertErr) {
        if (insertErr.writeErrors && Array.isArray(insertErr.writeErrors)) {
          insertedCount = insertErr.insertedDocs ? insertErr.insertedDocs.length : (recordsToInsert.length - insertErr.writeErrors.length);
          for (const we of insertErr.writeErrors) {
            skipped.push({
              email: we.err?.op?.email || 'duplicate',
              reason: we.err?.errmsg || 'Duplicate key or write error'
            });
          }
        } else {
          throw insertErr;
        }
      }
    }

    res.status(201).json({
      success: true,
      total_received: users.length,
      inserted_count: insertedCount,
      skipped_count: skipped.length,
      skipped,
      message: `Bulk import completed: ${insertedCount} inserted, ${skipped.length} skipped.`
    });
    await auditService.log('USERS_BULK_IMPORTED', req.userEmail, req.userRole, {
      total_received: users.length,
      inserted_count: insertedCount,
      skipped_count: skipped.length,
      college_id: tenant.collegeId || null,
    }, req.ip, { module: 'ADMIN', collegeId: tenant.collegeId || null });
  } catch (error) {
    reportInternalError(res, error, 'Management');
  }
});

// Mount extended Admin Operations sub-router
const adminOperationsRouter = require('./adminOperations');
router.use('/', adminOperationsRouter);

module.exports = router;
