'use strict';

const User = require('../../models/User');
const Invitation = require('../../models/Invitation');
const { buildTenantUserFilter } = require('../../utils/tenantScope');
const auditService = require('../../services/auditService');

function csvCell(val) {
  let s = (val === null || val === undefined) ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return '"' + s.replace(/"/g, '""') + '"';
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildUserQueryFilter(tenant, params = {}, callerRole = 'admin') {
  const filter = buildTenantUserFilter(tenant);
  const cleanCallerRole = String(callerRole || '').toLowerCase();

  // Super Admin accounts stay outside ordinary institutional management unless caller IS super_admin
  if (cleanCallerRole !== 'super_admin') {
    filter.$and = filter.$and || [];
    filter.$and.push({ role: { $ne: 'super_admin' } });
  }

  if (params.role && params.role !== 'all') {
    const r = String(params.role).trim().toLowerCase();
    if (cleanCallerRole !== 'super_admin' && r === 'super_admin') {
      filter._id = null;
      return filter;
    }
    filter.role = r;
  }

  if (params.account_status && params.account_status !== 'all') {
    filter.account_status = String(params.account_status).trim().toLowerCase();
  }
  if (params.department && params.department !== 'all') {
    filter.department = String(params.department).trim();
  }
  if (params.course && params.course !== 'all') {
    filter.course = String(params.course).trim();
  }
  if (params.section && params.section !== 'all') {
    filter.section = String(params.section).trim();
  }
  if (params.campus && params.campus !== 'all') {
    filter.campus = String(params.campus).trim();
  }
  if (params.semester && params.semester !== 'all') {
    filter.semester = String(params.semester).trim();
  }
  if (params.academic_year && params.academic_year !== 'all') {
    filter.academic_year = String(params.academic_year).trim();
  }
  if (params.custom_role && params.custom_role !== 'all') {
    filter.custom_role = String(params.custom_role).trim();
  }
  if (params.email_verified !== undefined && params.email_verified !== '' && params.email_verified !== 'all') {
    filter.email_verified = String(params.email_verified) === 'true';
  }
  if (params.invitation_status && params.invitation_status !== 'all') {
    const inv = String(params.invitation_status).toLowerCase();
    if (inv === 'accepted') filter.setup_completed = true;
    else if (inv === 'pending') {
      filter.setup_completed = { $ne: true };
      filter.invited_at = { $ne: null };
    } else if (inv === 'not_invited') {
      filter.setup_completed = { $ne: true };
      filter.invited_at = null;
    }
  }
  if (params.from || params.to) {
    filter.created_at = {};
    if (params.from) {
      const dFrom = new Date(params.from);
      if (!Number.isNaN(dFrom.getTime())) filter.created_at.$gte = dFrom;
    }
    if (params.to) {
      const dTo = new Date(params.to);
      if (!Number.isNaN(dTo.getTime())) {
        dTo.setHours(23, 59, 59, 999);
        filter.created_at.$lte = dTo;
      }
    }
    if (Object.keys(filter.created_at).length === 0) delete filter.created_at;
  }

  const searchRaw = params.q !== undefined ? params.q : params.search;
  if (typeof searchRaw === 'string' && searchRaw.trim()) {
    const rx = new RegExp(escapeRegex(searchRaw.trim()), 'i');
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [
        { full_name: rx },
        { email: rx },
        { student_id: rx },
        { usn: rx },
        { roll_number: rx },
        { employee_id: rx },
      ],
    });
  }

  return filter;
}

async function exportUsers({ tenant, actorEmail, actorRole, filters = {}, userIds = null, format = 'csv', ip = '0.0.0.0' }) {
  const query = buildUserQueryFilter(tenant, filters, actorRole);
  if (Array.isArray(userIds) && userIds.length > 0) {
    const mongoose = require('mongoose');
    const validIds = userIds.filter((x) => mongoose.Types.ObjectId.isValid(x));
    query._id = { $in: validIds };
  }

  const users = await User.find(
    query,
    'full_name email role custom_role department course section semester academic_year campus student_id usn roll_number employee_id designation account_status email_verified biometric_registered setup_completed invited_at last_login_at created_at'
  ).sort({ role: 1, full_name: 1 }).limit(5000).lean();

  const invEmails = users.map((u) => u.email.toLowerCase());
  const invitations = invEmails.length > 0
    ? await Invitation.find({ email: { $in: invEmails } }, 'email status').sort({ created_at: -1 }).lean()
    : [];
  const invMap = new Map();
  for (const inv of invitations) {
    if (!invMap.has(inv.email)) invMap.set(inv.email, inv.status);
  }

  const cleanFormat = String(format || 'csv').toLowerCase() === 'excel' ? 'excel' : 'csv';
  const sep = cleanFormat === 'excel' ? '\t' : ',';
  const ext = cleanFormat === 'excel' ? 'xls' : 'csv';
  const mime = cleanFormat === 'excel' ? 'application/vnd.ms-excel; charset=utf-8' : 'text/csv; charset=utf-8';

  const headers = [
    'Full Name', 'Email', 'Role', 'Custom Role', 'Institutional ID', 'Employee ID',
    'Department', 'Course', 'Semester', 'Section', 'Academic Year', 'Campus',
    'Account Status', 'Email Verified', 'Invitation Status', 'Created Date', 'Last Sign In',
  ];

  const lines = [headers.map(csvCell).join(sep)];
  for (const u of users) {
    const invStatus = invMap.get(u.email.toLowerCase()) || (u.setup_completed ? 'accepted' : (u.invited_at ? 'pending' : 'not_invited'));
    lines.push([
      u.full_name,
      u.email,
      u.role,
      u.custom_role || '',
      u.student_id || u.usn || u.roll_number || '',
      u.employee_id || '',
      u.department || '',
      u.course || '',
      u.semester || '',
      u.section || '',
      u.academic_year || '',
      u.campus || 'Main Campus',
      u.account_status || 'active',
      u.email_verified ? 'Yes' : 'No',
      invStatus,
      u.created_at ? new Date(u.created_at).toISOString().slice(0, 10) : '',
      u.last_login_at ? new Date(u.last_login_at).toISOString() : '',
    ].map(csvCell).join(sep));
  }

  await auditService.log('USERS_EXPORTED', actorEmail, actorRole, {
    format: cleanFormat,
    exported_count: users.length,
    filters,
    college_id: tenant?.collegeId || null,
  }, ip, { module: 'ADMIN', collegeId: tenant?.collegeId || null });

  return {
    content: lines.join('\n'),
    filename: `users_export_${new Date().toISOString().slice(0, 10)}.${ext}`,
    mime,
    count: users.length,
  };
}

module.exports = {
  csvCell,
  buildUserQueryFilter,
  exportUsers,
};
