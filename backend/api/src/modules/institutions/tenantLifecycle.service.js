'use strict';

const College = require('../../models/College');
const User = require('../../models/User');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const SystemAuditLog = require('../../models/SystemAuditLog');
const { PLAN_ENTITLEMENTS } = require('../entitlements/entitlements.service');
const { ResourceNotFoundError, ValidationError } = require('../../shared/errors/AppError');

async function provisionInstitution({ name, code, plan = 'pilot', adminEmail, departments }, actorEmail) {
  if (!name || !code) {
    throw new ValidationError('Institution name and code are required.');
  }
  const cleanCode = String(code).trim().toUpperCase();
  const normalizedPlan = PLAN_ENTITLEMENTS[plan] ? plan : 'pilot';
  const domain = (adminEmail && adminEmail.includes('@') ? adminEmail.split('@')[1] : null) || `${cleanCode.toLowerCase()}.edu`;

  const existing = await College.findOne({ code: cleanCode }).lean();
  if (existing) {
    return { created: false, college: existing };
  }

  const college = await College.create({
    name: String(name).trim(),
    code: cleanCode,
    domain,
    admin_email: adminEmail ? String(adminEmail).trim().toLowerCase() : `admin@${domain}`,
    departments: Array.isArray(departments) && departments.length > 0 ? departments : ['Computer Science'],
    is_active: true,
    lifecycle_status: 'active',
    subscription: {
      plan: normalizedPlan,
      status: normalizedPlan === 'pilot' ? 'trialing' : 'active',
      student_quota: PLAN_ENTITLEMENTS[normalizedPlan].student_quota || 100000,
    },
  });

  await SystemAuditLog.create({
    actor_email: actorEmail || 'system',
    actor_role: 'super_admin',
    action: 'INSTITUTION_PROVISIONED',
    resource: cleanCode,
    details: { plan: normalizedPlan, collegeId: college._id.toString() },
  }).catch(() => { });

  return { created: true, college: college.toObject() };
}

async function setLifecycleStatus(code, lifecycleStatus, reason, actorEmail) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const isActive = lifecycleStatus === 'active';
  const updated = await College.findOneAndUpdate(
    { code: cleanCode },
    { $set: { lifecycle_status: lifecycleStatus, is_active: isActive } },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    throw new ResourceNotFoundError(`Institution ${cleanCode} not found.`);
  }

  await SystemAuditLog.create({
    actor_email: actorEmail || 'system',
    actor_role: 'super_admin',
    action: `INSTITUTION_${lifecycleStatus.toUpperCase()}`,
    resource: cleanCode,
    details: { reason: reason || null },
  }).catch(() => { });

  return updated;
}

async function exportInstitutionData(code, actorEmail) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const college = await College.findOne({ code: cleanCode }).lean();
  if (!college) {
    throw new ResourceNotFoundError(`Institution ${cleanCode} not found.`);
  }

  const cid = college._id.toString();
  const [users, sessions, attendanceCount] = await Promise.all([
    User.find({ $or: [{ college_id: cid }, { college_id: { $in: [null, ''] }, college: college.name }] })
      .select('email full_name role department semester usn student_id account_status created_at')
      .lean(),
    Session.find({ college_id: cid })
      .select('subject subject_code teacher_id status start_time expires_at')
      .lean(),
    Attendance.countDocuments({ college_id: cid }),
  ]);

  await SystemAuditLog.create({
    actor_email: actorEmail || 'system',
    actor_role: 'super_admin',
    action: 'INSTITUTION_DATA_EXPORTED',
    resource: cleanCode,
    details: { usersCount: users.length, sessionsCount: sessions.length, attendanceCount },
  }).catch(() => { });

  return {
    exportedAt: new Date().toISOString(),
    institution: {
      id: cid,
      name: college.name,
      code: college.code,
      lifecycle_status: college.lifecycle_status,
      subscription: college.subscription,
    },
    counts: { users: users.length, sessions: sessions.length, attendanceRecords: attendanceCount },
    users,
    sessions,
  };
}

module.exports = {
  provisionInstitution,
  setLifecycleStatus,
  exportInstitutionData,
};
