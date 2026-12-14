'use strict';

const { z } = require('zod');
const mongoose = require('mongoose');
const crypto = require('crypto');
const Leave = require('../../../models/Leave');
const AttendanceDispute = require('../../../models/AttendanceDispute');
const AIActionConfirmation = require('../../../models/AIActionConfirmation');
const { getAuthorizedWards } = require('../../../services/guardianService');

function registerLeaveAndCorrectionTools(registry) {
  registry.register({
    name: 'get_leave_and_dispute_status',
    description: 'Check recent leave applications and attendance correction disputes.',
    allowedRoles: ['student', 'parent', 'teacher', 'admin', 'hod'],
    requiresWardAuth: true,
    schema: z.object({
      studentEmail: z.string().email().optional(),
      limit: z.number().int().min(1).max(15).default(5),
    }),
    async execute(args, authCtx) {
      if (mongoose.connection.readyState !== 1) return { available: false, leaves: [], disputes: [] };
      const role = String(authCtx.userRole || 'student').toLowerCase();

      if (role === 'teacher') {
        const [leaves, disputes] = await Promise.all([
          Leave.find({ status: 'Pending' }).sort({ created_at: -1 }).limit(args.limit).lean(),
          AttendanceDispute.find({ status: { $in: ['pending', 'Pending'] } }).sort({ created_at: -1 }).limit(args.limit).lean(),
        ]);
        return { available: true, scope: 'pending_faculty_review', leaves, disputes };
      }

      let email = authCtx.userEmail.toLowerCase();
      if (role === 'parent') {
        const wards = await getAuthorizedWards(authCtx.userEmail);
        if (!wards.length) return { available: false, leaves: [], disputes: [] };
        email = (args.studentEmail || authCtx.selectedWardEmail || wards[0].email).toLowerCase();
      }

      const [leaves, disputes] = await Promise.all([
        Leave.find({ user_id: email }).sort({ created_at: -1 }).limit(args.limit).lean(),
        AttendanceDispute.find({ student_email: email }).sort({ created_at: -1 }).limit(args.limit).lean(),
      ]);
      return { available: true, scope: 'student', leaves, disputes };
    },
  });

  registry.register({
    name: 'prepare_leave_application',
    description: 'Prepare a structured leave application draft requiring explicit user confirmation before submission.',
    allowedRoles: ['student'],
    requiresConfirmation: true,
    schema: z.object({
      category: z.enum(['Medical', 'Academic', 'Personal', 'Emergency', 'Other']).default('Medical'),
      startDate: z.string().min(4).max(30),
      endDate: z.string().min(4).max(30),
      reason: z.string().min(3).max(500),
    }),
    async execute(args, authCtx) {
      const actionId = `act_${crypto.randomBytes(6).toString('hex')}`;
      const summary = `${args.category} leave from ${args.startDate} to ${args.endDate}: "${args.reason}"`;
      if (mongoose.connection.readyState === 1) {
        await AIActionConfirmation.create({
          action_id: actionId,
          user_email: authCtx.userEmail.toLowerCase(),
          user_role: 'student',
          college_id: authCtx.collegeId || null,
          action_type: 'submit_leave',
          payload: args,
          summary,
          status: 'pending',
          expires_at: new Date(Date.now() + 15 * 60 * 1000),
        });
      }
      return {
        requiresConfirmation: true,
        actionId,
        actionType: 'submit_leave',
        summary,
        payload: args,
      };
    },
  });

  registry.register({
    name: 'get_policy_and_governance_summary',
    description: 'Read-only summary of institutional attendance policy version, scoped rules, pending leave requests, and SLA-breached disputes for administrators.',
    allowedRoles: ['admin', 'super_admin', 'principal', 'hod', 'management'],
    schema: z.object({}),
    async execute(_args, authCtx) {
      if (mongoose.connection.readyState !== 1) return { available: false };
      const { resolveAdminTenant } = require('../../../utils/tenantScope');
      const AttendancePolicyRule = require('../../../models/AttendancePolicyRule');
      const tenant = await resolveAdminTenant({
        userEmail: authCtx.userEmail,
        userRole: authCtx.userRole,
        userCollegeId: authCtx.collegeId || null,
        query: {},
      });
      if (!tenant.isSuperAdmin && !tenant.collegeId) {
        return { available: false, reason: 'Institution scope required.' };
      }
      const cFilter = tenant.collegeId ? { college_id: tenant.collegeId } : {};
      const [rulesCount, pendingLeaves, openDisputes, overdueDisputes] = await Promise.all([
        AttendancePolicyRule.countDocuments({ ...cFilter, status: 'active' }),
        Leave.countDocuments({ ...cFilter, status: { $in: ['Pending', 'Under Review', 'Clarification'] } }),
        AttendanceDispute.countDocuments({ ...cFilter, status: { $in: ['Pending', 'Under Review', 'Clarification', 'Escalated'] } }),
        AttendanceDispute.countDocuments({
          ...cFilter,
          status: { $in: ['Pending', 'Under Review', 'Clarification'] },
          deadline_at: { $lt: new Date() },
        }),
      ]);
      const pol = tenant.collegeDoc?.attendance_policy || {};
      return {
        available: true,
        policy: {
          min_percentage: pol.min_percentage ?? 75,
          warning_percentage: pol.warning_percentage ?? 80,
          half_day_weight: pol.half_day_weight ?? 0.5,
          dispute_deadline_days: pol.dispute_deadline_days ?? 14,
          current_version: (tenant.collegeDoc?.policy_history || []).length,
        },
        scoped_rules_count: rulesCount,
        pending_leaves_count: pendingLeaves,
        open_disputes_count: openDisputes,
        overdue_sla_disputes_count: overdueDisputes,
      };
    },
  });
}

module.exports = { registerLeaveAndCorrectionTools };
