'use strict';

const mongoose = require('mongoose');
const crypto = require('crypto');

const College = require('../../models/College');
const User = require('../../models/User');
const Leave = require('../../models/Leave');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const AttendanceDispute = require('../../models/AttendanceDispute');
const AttendancePolicyRule = require('../../models/AttendancePolicyRule');
const AttendanceAuditLog = require('../../models/AttendanceAuditLog');

const auditService = require('../../services/auditService');
const notificationService = require('../../services/notificationService');
const { notifyAuthorizedGuardians } = require('../../services/guardianService');
const cache = require('../../utils/cache');
const { isSameTenant, buildTenantUserFilter } = require('../../utils/tenantScope');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../admin/interconnection.service');
const { emitStreamEvent } = require('./attendance.events');
const {
  ok,
  fail,
  escapeRegex,
  requireTenantCollegeId,
  emitAttendanceSideEffects,
  randomReceipt,
} = require('./adminCommandCentre.helpers');

// ─── 1. Scoped Attendance Policy Overrides & Version Rollback ─────────────
async function listPolicyRules(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const filter = { ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  else filter.status = 'active';
  if (query.scope && query.scope !== 'all') filter.scope = String(query.scope);

  const rules = await AttendancePolicyRule.find(filter).sort({ scope: 1, scope_value: 1, updated_at: -1 }).lean();
  return ok({ rules: rules.map((r) => ({ ...r, id: r._id.toString() })) });
}

async function upsertPolicyRule(tenant, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  if (!tenant.collegeId) return fail('Institution assignment is required.', 400);

  const scope = ['department', 'programme', 'subject', 'semester'].includes(String(body.scope || '').toLowerCase())
    ? String(body.scope).toLowerCase()
    : null;
  const scopeValue = String(body.scope_value || '').trim();
  const minPct = Number(body.min_percentage);
  if (!scope || !scopeValue) return fail('scope (department/programme/subject/semester) and scope_value are required.');
  if (Number.isNaN(minPct) || minPct < 0 || minPct > 100) return fail('min_percentage must be between 0 and 100.');

  const warningPct = body.warning_percentage != null && body.warning_percentage !== ''
    ? Math.max(0, Math.min(100, Number(body.warning_percentage)))
    : null;
  const halfDayWeight = body.half_day_weight != null && body.half_day_weight !== ''
    ? Math.max(0, Math.min(1, Number(body.half_day_weight)))
    : 0.5;
  const reason = String(body.reason || 'Scoped attendance policy rule configured').trim().slice(0, 300);

  const existing = await AttendancePolicyRule.findOne({
    college_id: tenant.collegeId,
    scope,
    scope_value: scopeValue,
    status: 'active',
  }).lean();

  const saved = await AttendancePolicyRule.findOneAndUpdate(
    { college_id: tenant.collegeId, scope, scope_value: scopeValue, status: 'active' },
    {
      $set: {
        min_percentage: minPct,
        warning_percentage: warningPct,
        late_counts_as_present: body.late_counts_as_present !== undefined ? Boolean(body.late_counts_as_present) : true,
        excused_counts_as_present: body.excused_counts_as_present !== undefined ? Boolean(body.excused_counts_as_present) : true,
        approved_leave_counts_as_present: Boolean(body.approved_leave_counts_as_present),
        half_day_weight: halfDayWeight,
        reason,
        updated_by: actor.email,
        updated_at: new Date(),
      },
      $inc: { version: 1 },
      $setOnInsert: { created_at: new Date() },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  cache.invalidate('t:');
  await auditService.log('POLICY_RULE_UPDATED', actor.email, actor.role, {
    rule_id: saved._id.toString(),
    scope,
    scope_value: scopeValue,
    min_percentage: minPct,
    reason,
    college_id: tenant.collegeId,
  }, actor.ip || '127.0.0.1', { module: 'ATTENDANCE', entityId: saved._id.toString(), collegeId: tenant.collegeId });

  emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_POLICY_RULE_CHANGED, {
    collegeId: tenant.collegeId,
    actorEmail: actor.email,
    resourceType: 'policy_rule',
    resourceId: saved._id.toString(),
    summary: { scope, scope_value: scopeValue, min_percentage: minPct },
  });

  return ok({ rule: { ...saved, id: saved._id.toString() } }, existing ? 200 : 201);
}

async function archivePolicyRule(tenant, id, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail('Invalid policy rule ID.');

  const archived = await AttendancePolicyRule.findOneAndUpdate(
    { _id: id, ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) },
    { $set: { status: 'archived', updated_by: actor.email, updated_at: new Date() } },
    { returnDocument: 'after' }
  ).lean();
  if (!archived) return fail('Policy rule not found.', 404);

  cache.invalidate('t:');
  emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_POLICY_RULE_CHANGED, {
    collegeId: tenant.collegeId,
    actorEmail: actor.email,
    resourceType: 'policy_rule',
    resourceId: id,
    summary: { action: 'archived', scope: archived.scope, scope_value: archived.scope_value },
  });

  return ok({ rule: { ...archived, id: archived._id.toString() } });
}

async function rollbackPolicyVersion(tenant, versionNumber, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  if (!tenant.collegeId) return fail('Institution assignment required.', 400);

  const ver = Number(versionNumber);
  const reason = String(body.reason || '').trim();
  if (!Number.isInteger(ver) || ver < 1) return fail('Valid policy version number is required.');
  if (reason.length < 5) return fail('A rollback reason (min 5 characters) is required.');

  const collegeDoc = await College.findById(tenant.collegeId).lean();
  if (!collegeDoc) return fail('Institution not found.', 404);

  const entry = (collegeDoc.policy_history || []).find((h) => Number(h.version) === ver);
  if (!entry || !entry.snapshot) {
    return fail(`Policy version v${ver} snapshot not found.`, 404);
  }

  const nextVersion = (collegeDoc.policy_history?.length || 0) + 1;
  const restoredPolicy = {
    ...(collegeDoc.attendance_policy || {}),
    ...entry.snapshot,
  };
  const historyPush = {
    version: nextVersion,
    changed_by: actor.email,
    changed_at: new Date(),
    reason: `Rollback to v${ver}: ${reason}`.slice(0, 300),
    snapshot: collegeDoc.attendance_policy || {},
  };

  const updated = await College.findByIdAndUpdate(
    tenant.collegeId,
    { $set: { attendance_policy: restoredPolicy }, $push: { policy_history: historyPush } },
    { returnDocument: 'after' }
  ).lean();

  cache.invalidate('t:');
  await auditService.log('POLICY_ROLLBACK', actor.email, actor.role, {
    rolled_back_to: ver,
    new_version: nextVersion,
    reason,
    college_id: tenant.collegeId,
  }, actor.ip || '127.0.0.1', { module: 'ATTENDANCE', entityId: tenant.collegeId, collegeId: tenant.collegeId });

  emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_POLICY_UPDATED, {
    collegeId: tenant.collegeId,
    actorEmail: actor.email,
    resourceType: 'policy',
    resourceId: tenant.collegeId,
    summary: { version: nextVersion, rolled_back_to: ver, reason },
  });

  return ok({ policy: updated.attendance_policy, version: nextVersion, history: (updated.policy_history || []).slice(-10).reverse() });
}

// ─── 2. Admin Leave Governance, Bulk Actions & Attendance Sync ────────────
async function queryAdminLeaves(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const userFilter = buildTenantUserFilter(tenant, { role: 'student' });
  if (query.department) userFilter.department = String(query.department).trim();
  const students = await User.find(userFilter, 'email full_name student_id usn roll_number department section semester').lean();
  const stMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));
  const studentEmails = students.map((s) => s.email.toLowerCase());

  const filter = studentEmails.length > 0
    ? { user_id: { $in: studentEmails } }
    : (tenant.isSuperAdmin && !tenant.collegeId && !query.department ? {} : { _id: null });

  if (query.status && query.status !== 'all') filter.status = String(query.status).trim();
  if (query.category && query.category !== 'all') filter.category = String(query.category).trim();
  if (query.q) {
    const re = new RegExp(escapeRegex(String(query.q).trim()), 'i');
    const matchedStudentEmails = students
      .filter((s) => re.test(s.full_name || '') || re.test(s.email || '') || re.test(s.student_id || '') || re.test(s.usn || ''))
      .map((s) => s.email.toLowerCase());
    filter.$or = [
      { user_id: re },
      { reason: re },
      ...(matchedStudentEmails.length ? [{ user_id: { $in: matchedStudentEmails } }] : []),
    ];
  }

  const leaves = await Leave.find(filter).sort({ created_at: -1 }).limit(200).lean();

  // Compute overlap indicator across active leaves
  const activeStatuses = ['Pending', 'Under Review', 'Clarification', 'Approved'];
  const activeEmails = [...new Set(leaves.map((l) => l.user_id.toLowerCase()))];
  const activePeers = activeEmails.length
    ? await Leave.find({ user_id: { $in: activeEmails }, status: { $in: activeStatuses } }, '_id user_id start_date end_date status').lean()
    : [];

  return ok({
    total: leaves.length,
    leaves: leaves.map((l) => {
      const st = stMap.get(String(l.user_id).toLowerCase());
      const hasOverlap = activePeers.some(
        (p) =>
          p._id.toString() !== l._id.toString() &&
          p.user_id.toLowerCase() === l.user_id.toLowerCase() &&
          p.start_date <= l.end_date &&
          p.end_date >= l.start_date
      );
      return {
        ...l,
        id: l._id.toString(),
        _id: undefined,
        student_name: st?.full_name || l.user_id,
        student_id: st?.student_id || st?.usn || st?.roll_number || '',
        department: st?.department || l.department || '',
        section: st?.section || l.section || '',
        semester: st?.semester || l.semester || '',
        has_overlap: hasOverlap,
      };
    }),
  });
}

async function bulkLeaveAction(tenant, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const { leave_ids, status, remarks } = body;
  if (!Array.isArray(leave_ids) || leave_ids.length === 0 || leave_ids.length > 100) {
    return fail('leave_ids must be a non-empty array (max 100).');
  }
  if (!['Approved', 'Rejected', 'Under Review', 'Clarification'].includes(status)) {
    return fail('Invalid leave action status.');
  }
  const cleanRemarks = String(remarks || `Admin bulk ${status}`).trim().slice(0, 500);
  const validIds = leave_ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (validIds.length === 0) return fail('No valid leave IDs provided.');

  const now = new Date();
  let updatedCount = 0;
  const skipped = [];

  for (const id of validIds) {
    const existing = await Leave.findById(id).lean();
    if (!existing) {
      skipped.push({ id, reason: 'Not found' });
      continue;
    }
    const stu = await User.findOne({ email: existing.user_id.toLowerCase() }, 'college college_id').lean();
    if (!isSameTenant(tenant, existing.college_id ? { college_id: existing.college_id } : stu)) {
      skipped.push({ id, reason: 'Cross-institution access denied' });
      continue;
    }
    if (!['Pending', 'Under Review', 'Clarification'].includes(existing.status)) {
      skipped.push({ id, reason: `Already finalized (${existing.status})` });
      continue;
    }

    const updated = await Leave.findOneAndUpdate(
      { _id: id, status: { $in: ['Pending', 'Under Review', 'Clarification'] } },
      {
        $set: {
          status,
          approval_stage: ['Approved', 'Rejected'].includes(status) ? 'completed' : 'admin',
          remarks: cleanRemarks,
          reviewed_by: actor.email,
          reviewed_at: now,
          updated_at: now,
        },
        $push: {
          status_history: { status, actor: actor.email, note: cleanRemarks, timestamp: now },
        },
      },
      { returnDocument: 'after' }
    ).lean();
    if (!updated) {
      skipped.push({ id, reason: 'Concurrent update conflict' });
      continue;
    }

    updatedCount++;
    cache.invalidateAnalyticsForUser(updated.user_id);
    notificationService.createNotification(
      updated.user_id,
      `Leave ${status}`,
      `Your leave (${updated.start_date} to ${updated.end_date}) has been marked ${status.toLowerCase()}.`,
      'leave_status',
      'High',
      { leave_id: id, status }
    ).catch(() => {});
  }

  await AttendanceAuditLog.create({
    actor_email: actor.email,
    college_id: tenant.collegeId || undefined,
    role: actor.role,
    action: 'LEAVE_BULK_ACTION',
    target_resource: 'leave:bulk',
    details: { status, updated_count: updatedCount, skipped_count: skipped.length, remarks: cleanRemarks },
    ip_address: actor.ip || '127.0.0.1',
  }).catch(() => {});

  return ok({ updated_count: updatedCount, skipped_count: skipped.length, skipped });
}

async function previewOrSyncLeaveToAttendance(tenant, leaveId, { commit = false, reason = '' } = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  if (!mongoose.Types.ObjectId.isValid(leaveId)) return fail('Invalid leave ID.');

  const leave = await Leave.findById(leaveId);
  if (!leave) return fail('Leave request not found.', 404);
  const student = await User.findOne({ email: leave.user_id.toLowerCase() }, 'email full_name college college_id department section semester').lean();
  if (!isSameTenant(tenant, leave.college_id ? { college_id: leave.college_id } : student)) {
    return fail('Forbidden: Cross-institution leave access denied.', 403);
  }
  if (leave.status !== 'Approved') {
    return fail(`Only Approved leaves can synchronize to attendance sessions (current status: ${leave.status}).`, 409);
  }

  const startDt = new Date(`${leave.start_date}T00:00:00.000Z`);
  const endDt = new Date(`${leave.end_date}T23:59:59.999Z`);
  const sessFilter = {
    status: { $nin: ['cancelled', 'archived'] },
    start_time: { $gte: startDt, $lte: endDt },
  };
  if (tenant.collegeId || student?.college_id) sessFilter.college_id = tenant.collegeId || student.college_id;
  if (student?.department) sessFilter.$or = [{ department: student.department }, { department: null }, { department: { $exists: false } }];

  const sessions = await Session.find(sessFilter).lean();
  const sessIds = sessions.map((s) => s._id.toString());
  const existingAtt = sessIds.length
    ? await Attendance.find({ student_email: leave.user_id.toLowerCase(), session_id: { $in: sessIds } }).lean()
    : [];
  const attMap = new Map(existingAtt.map((a) => [a.session_id, a]));

  const rows = sessions.map((s) => {
    const sid = s._id.toString();
    const rec = attMap.get(sid);
    return {
      session_id: sid,
      subject: s.subject,
      start_time: s.start_time,
      current_status: rec ? rec.status : 'Unrecorded',
      is_finalised: Boolean(rec?.is_finalised),
      eligible_for_sync: !rec?.is_finalised,
    };
  });

  if (!commit) {
    return ok({
      leave_id: leaveId,
      student_email: leave.user_id,
      date_range: `${leave.start_date} to ${leave.end_date}`,
      total_sessions: rows.length,
      syncable_count: rows.filter((r) => r.eligible_for_sync).length,
      sessions: rows,
    });
  }

  const syncReason = String(reason || `Approved leave (${leave.category}): ${leave.start_date} to ${leave.end_date}`).trim().slice(0, 400);
  const now = new Date();
  let synced = 0;

  for (const row of rows) {
    if (!row.eligible_for_sync) continue;
    const saved = await Attendance.findOneAndUpdate(
      { student_email: leave.user_id.toLowerCase(), session_id: row.session_id, is_finalised: { $ne: true } },
      {
        $set: {
          college_id: tenant.collegeId || student?.college_id || undefined,
          subject: row.subject,
          department: student?.department || undefined,
          section: student?.section || undefined,
          semester: student?.semester || undefined,
          receipt_id: randomReceipt('SF-LV'),
          status: 'Approved leave',
          verified_by: 'manual',
          source: 'manual',
          marked_by: actor.email,
          previous_status: row.current_status,
          reason: syncReason,
          remarks: syncReason,
          is_voided: false,
          updated_at: now,
        },
        $inc: { version: 1 },
        $setOnInsert: { timestamp: row.start_time || now },
        $push: {
          edit_history: {
            previous_status: row.current_status,
            updated_status: 'Approved leave',
            actor_email: actor.email,
            reason: syncReason,
            source: 'leave_sync',
            is_override: false,
            timestamp: now,
          },
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    if (saved) {
      synced++;
      await emitAttendanceSideEffects({
        collegeId: tenant.collegeId || student?.college_id,
        actor,
        record: saved,
        prevStatus: row.current_status,
        newStatus: 'Approved leave',
        reason: syncReason,
        source: 'manual',
        domainEvent: DOMAIN_EVENTS.ATTENDANCE_CORRECTED,
        auditAction: 'LEAVE_SYNCED_ATTENDANCE',
        notifyStudent: false,
      });
    }
  }

  leave.synced_attendance_count = (leave.synced_attendance_count || 0) + synced;
  leave.updated_at = now;
  await leave.save();

  return ok({ leave_id: leaveId, synced_count: synced, total_sessions: rows.length });
}

// ─── 3. Dispute SLA Governance & Bulk Resolution ──────────────────────────
async function queryAdminDisputes(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const userFilter = buildTenantUserFilter(tenant, { role: 'student' });
  const students = await User.find(userFilter, 'email full_name student_id usn roll_number department section semester').lean();
  const stMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));
  const studentEmails = students.map((s) => s.email.toLowerCase());

  const filter = tenant.isSuperAdmin && !tenant.collegeId
    ? {}
    : (studentEmails.length > 0 ? { $or: [{ college_id: tenant.collegeId }, { student_email: { $in: studentEmails } }] } : { _id: null });

  if (query.status && query.status !== 'all') filter.status = String(query.status).trim();
  if (query.reason_category && query.reason_category !== 'all') filter.reason_category = String(query.reason_category).trim();
  if (query.sla === 'overdue') {
    filter.deadline_at = { $lt: new Date() };
    filter.status = { $in: ['Pending', 'Under Review', 'Clarification'] };
  }
  if (query.q) {
    const re = new RegExp(escapeRegex(String(query.q).trim()), 'i');
    filter.$and = [...(filter.$and || []), { $or: [{ student_email: re }, { subject: re }, { reason: re }] }];
  }

  const disputes = await AttendanceDispute.find(filter).sort({ created_at: -1 }).limit(150).lean();
  const nowMs = Date.now();

  return ok({
    total: disputes.length,
    disputes: disputes.map((d) => {
      const st = stMap.get(String(d.student_email).toLowerCase());
      const openState = ['Pending', 'Under Review', 'Clarification'].includes(d.status);
      const isOverdue = Boolean(openState && d.deadline_at && new Date(d.deadline_at).getTime() < nowMs);
      return {
        ...d,
        id: d._id.toString(),
        _id: undefined,
        student_name: st?.full_name || d.student_email,
        student_id: st?.student_id || st?.usn || st?.roll_number || '',
        department: st?.department || '',
        sla_overdue: isOverdue,
      };
    }),
  });
}

async function scanAndEscalateDisputeSla(tenant, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const autoDays = Number(tenant.collegeDoc?.attendance_policy?.auto_escalate_dispute_days || 7);
  const cutoff = new Date(Date.now() - autoDays * 86400000);
  const filter = {
    ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}),
    status: { $in: ['Pending', 'Under Review', 'Clarification'] },
    $or: [{ deadline_at: { $lt: new Date() } }, { created_at: { $lt: cutoff }, deadline_at: { $exists: false } }],
  };

  const overdue = await AttendanceDispute.find(filter);
  const now = new Date();
  let escalatedCount = 0;

  for (const d of overdue) {
    d.sla_breached = true;
    d.status = 'Escalated';
    d.escalated_to = d.escalated_to || 'admin';
    d.escalated_at = now;
    d.updated_at = now;
    d.audit_trail.push({
      status: 'Escalated',
      actor: actor.email,
      role: actor.role,
      note: `Auto-escalated due to SLA deadline breach (${autoDays}d window)`,
      timestamp: now,
    });
    await d.save();
    escalatedCount++;

    emitAdminDomainEvent(DOMAIN_EVENTS.DISPUTE_ESCALATED, {
      collegeId: tenant.collegeId || d.college_id,
      actorEmail: actor.email,
      resourceType: 'dispute',
      resourceId: d._id.toString(),
      summary: { student_email: d.student_email, subject: d.subject },
      targetEmails: [d.student_email],
    });
  }

  if (escalatedCount > 0) {
    await AttendanceAuditLog.create({
      actor_email: actor.email,
      college_id: tenant.collegeId || undefined,
      role: actor.role,
      action: 'DISPUTE_ESCALATED',
      target_resource: 'disputes:sla_scan',
      details: { escalated_count: escalatedCount, threshold_days: autoDays },
      ip_address: actor.ip || '127.0.0.1',
    }).catch(() => {});
  }

  return ok({ scanned_at: now.toISOString(), escalated_count: escalatedCount });
}

async function bulkResolveDisputes(tenant, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const { dispute_ids, action, remarks, confirm_finalised_override = false } = body;
  if (!Array.isArray(dispute_ids) || dispute_ids.length === 0 || dispute_ids.length > 100) {
    return fail('dispute_ids must be a non-empty array (max 100).');
  }
  const act = String(action || '').toLowerCase();
  if (!['approve', 'reject', 'escalate'].includes(act)) {
    return fail('action must be approve, reject, or escalate.');
  }
  const cleanRemarks = String(remarks || `Admin bulk ${act}`).trim().slice(0, 500);
  const validIds = dispute_ids.filter((id) => mongoose.Types.ObjectId.isValid(id));

  const now = new Date();
  let resolvedCount = 0;
  const rejected = [];

  for (const id of validIds) {
    const existing = await AttendanceDispute.findById(id).lean();
    if (!existing) {
      rejected.push({ id, reason: 'Not found' });
      continue;
    }
    if (!isSameTenant(tenant, { college_id: existing.college_id })) {
      rejected.push({ id, reason: 'Cross-institution access denied' });
      continue;
    }
    if (!['Pending', 'Under Review', 'Clarification', 'Escalated'].includes(existing.status)) {
      rejected.push({ id, reason: `Already ${existing.status}` });
      continue;
    }

    if (act === 'approve') {
      const attExisting = await Attendance.findOne({ student_email: existing.student_email, session_id: existing.session_id }).lean();
      if (attExisting?.is_finalised && !confirm_finalised_override) {
        rejected.push({ id, reason: 'Finalised record requires explicit override confirmation' });
        continue;
      }
      const targetStatus = existing.requested_status || 'Present';
      const updatedAtt = await Attendance.findOneAndUpdate(
        {
          student_email: existing.student_email,
          session_id: existing.session_id,
          ...(confirm_finalised_override ? {} : { is_finalised: { $ne: true } }),
        },
        {
          $set: {
            status: targetStatus,
            verified_by: 'manual',
            source: 'correction',
            marked_by: actor.email,
            previous_status: attExisting?.status || existing.original_status || 'Absent',
            reason: cleanRemarks,
            subject: existing.subject || undefined,
            college_id: existing.college_id || tenant.collegeId || undefined,
            remarks: cleanRemarks,
            is_voided: false,
            updated_at: now,
          },
          $inc: { version: 1 },
          $setOnInsert: { timestamp: existing.session_date || now },
          $push: {
            edit_history: {
              previous_status: attExisting?.status || existing.original_status || 'Absent',
              updated_status: targetStatus,
              actor_email: actor.email,
              reason: cleanRemarks,
              source: 'dispute_bulk',
              is_override: Boolean(attExisting?.is_finalised && confirm_finalised_override),
              timestamp: now,
            },
          },
        },
        { upsert: true, returnDocument: 'after' }
      );
      if (!updatedAtt) {
        rejected.push({ id, reason: 'Finalised concurrently' });
        continue;
      }
      cache.invalidateAnalyticsForUser(existing.student_email);
    }

    const nextStatus = act === 'approve' ? 'Approved' : act === 'reject' ? 'Rejected' : 'Escalated';
    const updatedDisp = await AttendanceDispute.findOneAndUpdate(
      { _id: id, status: { $in: ['Pending', 'Under Review', 'Clarification', 'Escalated'] } },
      {
        $set: {
          status: nextStatus,
          resolved_by: actor.email,
          remarks: cleanRemarks,
          is_finalised_override: Boolean(act === 'approve' && confirm_finalised_override),
          updated_at: now,
          ...(act !== 'escalate' ? { resolved_at: now } : { escalated_to: 'admin', escalated_at: now }),
        },
        $push: {
          audit_trail: { status: nextStatus, actor: actor.email, role: actor.role, note: cleanRemarks, timestamp: now },
        },
      },
      { returnDocument: 'after' }
    ).lean();
    if (!updatedDisp) {
      rejected.push({ id, reason: 'Concurrent update' });
      continue;
    }

    resolvedCount++;
    emitStreamEvent(tenant.collegeId || existing.college_id, {
      event: DOMAIN_EVENTS.DISPUTE_STATUS_CHANGED,
      dispute_id: id,
      status: nextStatus,
    });
  }

  await AttendanceAuditLog.create({
    actor_email: actor.email,
    college_id: tenant.collegeId || undefined,
    role: actor.role,
    action: 'DISPUTE_BULK_RESOLVED',
    target_resource: 'disputes:bulk',
    details: { action: act, resolved_count: resolvedCount, rejected_count: rejected.length, remarks: cleanRemarks },
    ip_address: actor.ip || '127.0.0.1',
  }).catch(() => {});

  return ok({ resolved_count: resolvedCount, rejected_count: rejected.length, rejected });
}

module.exports = {
  listPolicyRules,
  upsertPolicyRule,
  archivePolicyRule,
  rollbackPolicyVersion,
  queryAdminLeaves,
  bulkLeaveAction,
  previewOrSyncLeaveToAttendance,
  queryAdminDisputes,
  scanAndEscalateDisputeSla,
  bulkResolveDisputes,
};
