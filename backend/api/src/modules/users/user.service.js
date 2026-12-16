'use strict';

const mongoose = require('mongoose');
const crypto = require('crypto');

const User = require('../../models/User');
const UserSession = require('../../models/UserSession');
const Invitation = require('../../models/Invitation');
const Attendance = require('../../models/Attendance');
const Leave = require('../../models/Leave');
const AttendanceDispute = require('../../models/AttendanceDispute');
const Session = require('../../models/Session');
const GuardianRelationship = require('../../models/GuardianRelationship');
const SystemAuditLog = require('../../models/SystemAuditLog');

const authService = require('../../services/authService');
const auditService = require('../../services/auditService');
const EmailService = require('../../services/emailService');
const { getStudentAttendanceSummary } = require('../../services/studentAttendanceService');
const { requestPasswordReset } = require('../auth/recovery/forgot-password.service');
const { isSameTenant, buildTenantUserFilter } = require('../../utils/tenantScope');
const { ROLE_PERMISSIONS } = require('../../shared/security/rbac');

const {
  INSTITUTIONAL_USER_ROLES,
  PROFILE_EDITABLE_STRING_FIELDS,
  HIGH_RISK_PROFILE_FIELDS,
  PLATFORM_PROTECTED_PERMISSIONS,
  isEmailValid,
  formatDirectoryUser,
  assertHierarchyAllowed,
  assertNoIdentifierConflicts,
} = require('./user.policy');
const { applyMembershipTransition } = require('./user.lifecycle');
const { inspectUserDependencies } = require('./user.dependencies');
const { buildUserQueryFilter } = require('./user.export.service');
const { DOMAIN_EVENTS, publishUserEvent } = require('./user.events');

const SAFE_USER_PROJECTION = '-password -mfa.totp_secret_encrypted -mfa.recovery_code_hashes';

async function listUsers({ tenant, callerRole, queryParams = {} }) {
  const page = Math.max(1, parseInt(queryParams.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(queryParams.limit, 10) || 25));
  const skip = (page - 1) * limit;

  const filter = buildUserQueryFilter(tenant, queryParams, callerRole);

  const allowedSorts = {
    full_name: 'full_name',
    email: 'email',
    role: 'role',
    department: 'department',
    account_status: 'account_status',
    created_at: 'created_at',
    last_login_at: 'last_login_at',
  };
  const sortField = allowedSorts[String(queryParams.sort_by || '')] || 'created_at';
  const sortDir = String(queryParams.sort_order || 'desc').toLowerCase() === 'asc' ? 1 : -1;

  const [total, rawUsers] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter)
      .select(
        'email full_name role custom_role department semester section course academic_year campus ' +
        'department_scope campus_scope college college_id student_id usn roll_number employee_id ' +
        'designation phone profilePhotoUrl avatar_url account_status email_verified biometric_registered ' +
        'setup_completed assigned_subjects assigned_sections permissions_override admission_date ' +
        'invited_at last_login_at institutions mfa.enabled version created_at'
      )
      .sort({ [sortField]: sortDir, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const emails = rawUsers.map((u) => u.email.toLowerCase());
  const invitations = emails.length > 0
    ? await Invitation.find({ email: { $in: emails } }, 'email status').sort({ created_at: -1 }).lean()
    : [];
  const invMap = new Map();
  for (const inv of invitations) {
    if (!invMap.has(inv.email)) invMap.set(inv.email, inv.status);
  }

  return {
    success: true,
    total,
    page,
    limit,
    total_pages: Math.max(1, Math.ceil(total / limit)),
    users: rawUsers.map((u) => formatDirectoryUser(u, tenant, invMap)),
  };
}

async function getUserDetail({ id, tenant, callerRole }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid user ID.' } };
  const user = await User.findById(id).select(SAFE_USER_PROJECTION).lean();
  if (!user) return { status: 404, body: { detail: 'User not found.' } };
  if (String(callerRole || '').toLowerCase() !== 'super_admin' && user.role === 'super_admin') {
    return { status: 403, body: { detail: 'Forbidden: Super Admin records are restricted.' } };
  }
  if (!isSameTenant(tenant, user)) {
    return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };
  }

  const email = user.email.toLowerCase();
  const sessionFilter = {
    userId: email,
    ...(tenant.collegeId && !tenant.isSuperAdmin
      ? { $or: [{ college_id: tenant.collegeId }, { college_id: { $exists: false } }] }
      : {}),
  };

  const [invitations, attendanceSummary, leaves, disputes, auditEvents, guardianLinks, teacherSessions, activeSessions, deps] = await Promise.all([
    Invitation.find({ email }).select('-token_hash').sort({ created_at: -1 }).limit(5).lean(),
    user.role === 'student' ? getStudentAttendanceSummary(email).catch(() => null) : Promise.resolve(null),
    Leave.find({ user_id: email }).sort({ created_at: -1 }).limit(15).lean(),
    AttendanceDispute.find({ student_email: email }).sort({ created_at: -1 }).limit(15).lean(),
    SystemAuditLog.find({ $or: [{ entity_id: id }, { actor_email: email }, { 'details.target_email': email }] })
      .sort({ created_at: -1 })
      .limit(25)
      .lean(),
    GuardianRelationship.find({ $or: [{ student_email: email }, { parent_email: email }] }).lean(),
    ['teacher', 'hod'].includes(user.role)
      ? Session.find({ teacher_id: email }).sort({ start_time: -1 }).limit(15).lean()
      : Promise.resolve([]),
    UserSession.find(sessionFilter).select('-tokenHash -refreshTokenHash -revokedRefreshTokenHashes').sort({ lastActive: -1 }).lean(),
    inspectUserDependencies(id, tenant),
  ]);

  const invMap = new Map();
  if (invitations[0]) invMap.set(email, invitations[0].status);

  const authMethods = [];
  if (user.password) authMethods.push('password');
  if (Array.isArray(user.oauth_providers)) {
    for (const op of user.oauth_providers) {
      if (op.provider && !authMethods.includes(op.provider)) authMethods.push(op.provider);
    }
  }

  const roleKey = String(user.role || 'student').toLowerCase();
  const effectivePermissions = [
    ...new Set([
      ...(ROLE_PERMISSIONS[roleKey] || []),
      ...(Array.isArray(user.permissions_override) ? user.permissions_override : []),
    ]),
  ];

  const profile = formatDirectoryUser(user, tenant, invMap);

  return {
    status: 200,
    body: {
      success: true,
      user: {
        ...profile,
        dob: user.dob || null,
        gender: user.gender || null,
        address: user.address || null,
        specialization: user.specialization || null,
        qualification: user.qualification || null,
        experience: user.experience || null,
        auth_methods: authMethods,
        effective_permissions: effectivePermissions,
        institutions: (user.institutions || []).map((m) => ({
          college_id: m.college_id,
          college_name: m.college_name,
          role: m.role,
          department: m.department || null,
          status: m.status,
          joined_at: m.joined_at || null,
        })),
      },
      attendance_summary: attendanceSummary
        ? {
          overall_attendance: attendanceSummary.overall_attendance,
          total_present: attendanceSummary.total_present,
          total_conducted: attendanceSummary.total_conducted,
          standing: attendanceSummary.standing,
        }
        : null,
      leaves: leaves.map((l) => ({ ...l, id: l._id.toString(), _id: undefined })),
      disputes: disputes.map((d) => ({ ...d, id: d._id.toString(), _id: undefined })),
      audit_events: auditEvents.map((a) => ({ ...a, id: a._id.toString(), _id: undefined })),
      guardian_links: guardianLinks.map((g) => ({ ...g, id: g._id.toString(), _id: undefined })),
      sessions: teacherSessions.map((s) => ({ ...s, id: s._id.toString(), _id: undefined })),
      active_sessions: activeSessions.map((s) => ({
        id: s._id.toString(),
        device: s.device,
        location: s.location || 'Unknown',
        auth_method: s.auth_method || 'password',
        college_id: s.college_id || null,
        lastActive: s.lastActive,
        created_at: s.created_at,
        expiry: s.expiry,
      })),
      invitations: invitations.map((i) => ({ ...i, id: i._id.toString(), _id: undefined })),
      dependencies: deps.found ? deps : null,
    },
  };
}

async function createUser({ body, tenant, actorEmail, callerRole, ip = '0.0.0.0' }) {
  const {
    email, full_name, role, department, semester, section, course, academic_year,
    campus, college, student_id, usn, roll_number, employee_id, designation, phone,
    admission_date, send_invite = false,
  } = body || {};

  if (!isEmailValid(email) || typeof full_name !== 'string' || !full_name.trim() || typeof role !== 'string' || !role.trim()) {
    return { status: 400, body: { detail: 'Valid email, full_name, and role are required.' } };
  }

  const targetRole = role.trim().toLowerCase();
  if (!INSTITUTIONAL_USER_ROLES.includes(targetRole) && !(callerRole === 'super_admin' && targetRole === 'super_admin')) {
    return { status: 400, body: { detail: `Unsupported role "${targetRole}".` } };
  }
  if (callerRole !== 'super_admin' && ['admin', 'super_admin'].includes(targetRole)) {
    return { status: 403, body: { detail: 'Forbidden: Cannot assign administrative roles.' } };
  }
  if (String(callerRole || '').toLowerCase() === 'hod') {
    const staff = await User.findOne({ email: actorEmail }, 'department').lean();
    if (!staff?.department) return { status: 403, body: { detail: 'HOD department is not configured.' } };
    if (!['student', 'teacher', 'staff'].includes(targetRole)) {
      return { status: 403, body: { detail: 'Forbidden: HOD can only provision student, teacher, or staff accounts.' } };
    }
    if (department && String(department).trim().toLowerCase() !== staff.department.toLowerCase()) {
      return { status: 403, body: { detail: 'Forbidden: HOD cannot create users outside their department.' } };
    }
  }

  const normalizedEmail = email.trim().toLowerCase();
  const resolvedCollege = (!tenant.isSuperAdmin && tenant.collegeName)
    ? tenant.collegeName
    : (typeof college === 'string' ? college.trim() : (tenant.collegeName || ''));
  const resolvedCollegeId = (!tenant.isSuperAdmin && tenant.collegeId)
    ? tenant.collegeId
    : (tenant.collegeId || undefined);

  // Enforce student capacity quota when configured on college subscription
  if (targetRole === 'student' && tenant.collegeDoc?.subscription?.student_quota && resolvedCollegeId) {
    const currentCount = await User.countDocuments({ college_id: resolvedCollegeId, role: 'student', account_status: { $ne: 'archived' } });
    if (currentCount >= Number(tenant.collegeDoc.subscription.student_quota)) {
      return { status: 403, body: { detail: 'Institution student subscription capacity reached.' } };
    }
  }

  const existing = await User.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    return { status: 409, body: { detail: `User with email ${normalizedEmail} already exists.` } };
  }

  const conflictMsg = await assertNoIdentifierConflicts({
    collegeId: resolvedCollegeId,
    collegeName: resolvedCollege,
    studentId: student_id,
    usn,
    employeeId: employee_id,
  });
  if (conflictMsg) {
    return { status: 409, body: { detail: conflictMsg } };
  }

  // Never create predictable passwords; hash high-entropy secret when invitation flow completes onboarding
  const initialSecret = typeof body.password === 'string' && body.password.trim()
    ? body.password.trim()
    : crypto.randomBytes(24).toString('hex');
  const hashedPassword = await authService.hashPassword(initialSecret);
  const now = new Date();
  const isInviteFlow = Boolean(send_invite) || !body.password;

  const newUser = new User({
    email: normalizedEmail,
    full_name: full_name.trim(),
    role: targetRole,
    password: hashedPassword,
    department: typeof department === 'string' ? department.trim() : '',
    semester: semester ? String(semester).trim() : '',
    section: typeof section === 'string' ? section.trim() : '',
    course: typeof course === 'string' ? course.trim() : '',
    academic_year: typeof academic_year === 'string' ? academic_year.trim() : '',
    campus: typeof campus === 'string' && campus.trim() ? campus.trim() : 'Main Campus',
    college: resolvedCollege,
    college_id: resolvedCollegeId,
    student_id: typeof student_id === 'string' ? student_id.trim() : (typeof usn === 'string' ? usn.trim() : (typeof roll_number === 'string' ? roll_number.trim() : '')),
    usn: typeof usn === 'string' ? usn.trim() : (typeof student_id === 'string' ? student_id.trim() : ''),
    roll_number: typeof roll_number === 'string' ? roll_number.trim() : '',
    employee_id: typeof employee_id === 'string' ? employee_id.trim() : '',
    designation: typeof designation === 'string' ? designation.trim() : '',
    phone: typeof phone === 'string' ? phone.trim() : '',
    admission_date: admission_date ? new Date(admission_date) : now,
    account_status: send_invite ? 'invited' : 'active',
    setup_completed: Boolean(body.password),
    invited_at: send_invite ? now : null,
    invited_by: send_invite ? actorEmail : null,
    institutions: resolvedCollegeId
      ? [{
        college_id: resolvedCollegeId,
        college_name: resolvedCollege,
        role: targetRole,
        department: typeof department === 'string' ? department.trim() : '',
        course: typeof course === 'string' ? course.trim() : '',
        section: typeof section === 'string' ? section.trim() : '',
        semester: semester ? String(semester).trim() : '',
        campus: typeof campus === 'string' && campus.trim() ? campus.trim() : 'Main Campus',
        status: send_invite ? 'invited' : 'active',
        joined_at: now,
      }]
      : [],
  });

  try {
    await newUser.save();
  } catch (saveErr) {
    if (saveErr.code === 11000) return { status: 409, body: { detail: `User with email ${normalizedEmail} already exists.` } };
    throw saveErr;
  }

  let invitationMeta = null;
  if (isInviteFlow && send_invite) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const ttlHours = tenant.collegeDoc?.registration_policy?.invitation_expiry_hours || 72;
    const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);
    await Invitation.create({
      token_hash: tokenHash,
      email: normalizedEmail,
      role: targetRole === 'super_admin' ? 'admin' : targetRole,
      college_id: resolvedCollegeId,
      college_name: resolvedCollege,
      department: newUser.department || undefined,
      invited_by: actorEmail,
      status: 'pending',
      expires_at: expiresAt,
    });
    if (typeof EmailService?.sendInvitationEmail === 'function') {
      await EmailService.sendInvitationEmail(normalizedEmail, newUser.full_name, rawToken, resolvedCollege || 'SmartFace').catch(() => { });
    }
    invitationMeta = { expires_at: expiresAt.toISOString(), status: 'pending' };
  }

  await auditService.log('USER_CREATED', actorEmail, callerRole, {
    target_email: normalizedEmail,
    target_role: targetRole,
    invited: Boolean(send_invite),
    college_id: resolvedCollegeId || null,
  }, ip, { module: 'ADMIN', entityId: newUser._id.toString(), collegeId: resolvedCollegeId || null });

  publishUserEvent(DOMAIN_EVENTS.USER_CREATED, {
    collegeId: resolvedCollegeId || null,
    actorEmail,
    userId: newUser._id.toString(),
    targetEmails: [normalizedEmail],
    summary: { role: targetRole },
  });

  return {
    status: 201,
    body: {
      success: true,
      message: send_invite ? 'User provisioned and invitation dispatched.' : 'User created successfully.',
      user: formatDirectoryUser(newUser, tenant),
      ...(invitationMeta ? { invitation: invitationMeta } : {}),
    },
  };
}

async function updateUserProfile({ id, body, tenant, actorEmail, callerRole, strictProfileSeparation = false, ip = '0.0.0.0' }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid user ID.' } };
  const targetUser = await User.findById(id);
  if (!targetUser) return { status: 404, body: { detail: 'User not found.' } };
  if (!isSameTenant(tenant, targetUser)) return { status: 403, body: { detail: 'Forbidden: Cross-institution user modification denied.' } };

  const hier = assertHierarchyAllowed(callerRole, targetUser.role, true);
  if (!hier.ok) return { status: 403, body: { detail: hier.detail } };

  if (String(callerRole || '').toLowerCase() === 'hod') {
    const staff = await User.findOne({ email: actorEmail }, 'department').lean();
    if (!staff?.department || targetUser.department?.toLowerCase() !== staff.department.toLowerCase()) {
      return { status: 403, body: { detail: 'Forbidden: HOD cannot modify users outside their department.' } };
    }
    if (body.department && String(body.department).trim().toLowerCase() !== staff.department.toLowerCase()) {
      return { status: 403, body: { detail: 'Forbidden: HOD cannot reassign user to another department.' } };
    }
  }

  // Enforce separation between ordinary profile updates and protected security/lifecycle workflows
  const attemptedHighRisk = HIGH_RISK_PROFILE_FIELDS.filter((f) => {
    if (body[f] === undefined) return false;
    if (f === 'role' && !strictProfileSeparation && String(body.role).trim().toLowerCase() === targetUser.role) return false;
    if ((f === 'college' || f === 'college_id') && callerRole === 'super_admin') return false;
    return true;
  });
  if (attemptedHighRisk.length > 0) {
    return {
      status: 400,
      body: {
        detail: `High-risk field(s) [${attemptedHighRisk.join(', ')}] must use dedicated protected workflow endpoints (role, suspension, membership, or password recovery).`,
      },
    };
  }

  const updates = {};
  for (const field of PROFILE_EDITABLE_STRING_FIELDS) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== 'string') return { status: 400, body: { detail: `${field} must be a string.` } };
      updates[field] = body[field].trim();
    }
  }
  if (callerRole === 'super_admin' && typeof body.college === 'string') {
    updates.college = body.college.trim();
  }
  if (body.semester !== undefined) updates.semester = String(body.semester).trim();
  if (Array.isArray(body.assigned_subjects)) updates.assigned_subjects = body.assigned_subjects.map((s) => String(s).trim()).filter(Boolean);
  if (Array.isArray(body.assigned_sections)) updates.assigned_sections = body.assigned_sections.map((s) => String(s).trim()).filter(Boolean);

  if (updates.student_id !== undefined || updates.usn !== undefined || updates.employee_id !== undefined) {
    const conflictMsg = await assertNoIdentifierConflicts({
      collegeId: tenant.collegeId || targetUser.college_id,
      collegeName: tenant.collegeName || targetUser.college,
      studentId: updates.student_id,
      usn: updates.usn,
      employeeId: updates.employee_id,
      excludeUserId: targetUser._id,
    });
    if (conflictMsg) return { status: 409, body: { detail: conflictMsg } };
  }

  const expectedVersion = body.if_version !== undefined ? Number(body.if_version) : null;
  if (expectedVersion !== null && !Number.isFinite(expectedVersion)) {
    return { status: 400, body: { detail: 'if_version must be a valid number.' } };
  }
  if (expectedVersion !== null && (targetUser.version || 1) !== expectedVersion) {
    return {
      status: 409,
      body: { detail: 'Record was modified by another administrator. Refresh and retry.', current_version: targetUser.version || 1 },
    };
  }

  const updateFilter = expectedVersion !== null
    ? {
      _id: id,
      ...(expectedVersion === 1
        ? { $or: [{ version: 1 }, { version: { $exists: false } }, { version: null }] }
        : { version: expectedVersion }),
    }
    : { _id: id };

  const updated = await User.findOneAndUpdate(
    updateFilter,
    { $set: updates, $inc: { version: 1 } },
    { returnDocument: 'after' }
  ).select(SAFE_USER_PROJECTION).lean();

  if (!updated) {
    const latest = await User.findById(id, 'version').lean();
    return {
      status: 409,
      body: { detail: 'Record was modified by another administrator. Refresh and retry.', current_version: latest?.version || 1 },
    };
  }

  await auditService.log('USER_UPDATED', actorEmail, callerRole, {
    target_email: targetUser.email,
    updated_fields: Object.keys(updates),
    college_id: tenant.collegeId || targetUser.college_id || null,
  }, ip, { module: 'ADMIN', entityId: id, collegeId: tenant.collegeId || targetUser.college_id || null });

  const academicChanged = ['department', 'course', 'semester', 'section', 'academic_year'].some((f) => updates[f] !== undefined && updates[f] !== targetUser[f]);
  if (academicChanged && targetUser.role === 'student') {
    publishUserEvent(DOMAIN_EVENTS.STUDENT_TRANSFERRED, {
      collegeId: tenant.collegeId || targetUser.college_id,
      actorEmail,
      userId: id,
      targetEmails: [targetUser.email],
      summary: { department: updated.department, course: updated.course, semester: updated.semester, section: updated.section },
    });
  } else {
    publishUserEvent(DOMAIN_EVENTS.USER_UPDATED, {
      collegeId: tenant.collegeId || targetUser.college_id,
      actorEmail,
      userId: id,
      targetEmails: [targetUser.email],
      summary: { updated_fields: Object.keys(updates) },
    });
  }

  return {
    status: 200,
    body: { success: true, message: 'User updated successfully.', user: formatDirectoryUser(updated, tenant) },
  };
}

async function initiatePasswordRecovery({ id, tenant, actorEmail, callerRole, ip = '0.0.0.0' }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid user ID.' } };
  const target = await User.findById(id, 'email role college college_id account_status').lean();
  if (!target) return { status: 404, body: { detail: 'User not found.' } };
  if (!isSameTenant(tenant, target)) return { status: 403, body: { detail: 'Forbidden: Cross-institution recovery denied.' } };
  const hier = assertHierarchyAllowed(callerRole, target.role, true);
  if (!hier.ok) return { status: 403, body: { detail: hier.detail } };

  // Reuse existing Forgot Password service; never expose OTP/tokens in API response
  await requestPasswordReset({ email: target.email, requestId: `admin-rec-${crypto.randomUUID()}` });

  await auditService.log('USER_RECOVERY_INITIATED', actorEmail, callerRole, {
    target_email: target.email,
    college_id: tenant.collegeId || target.college_id || null,
  }, ip, { module: 'SECURITY', entityId: id, collegeId: tenant.collegeId || target.college_id || null });

  return {
    status: 200,
    body: {
      success: true,
      email: target.email,
      message: `Authorised password recovery instructions dispatched to ${target.email}.`,
    },
  };
}

async function listUserSessions({ id, tenant }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid user ID.' } };
  const user = await User.findById(id, 'email college college_id').lean();
  if (!user) return { status: 404, body: { detail: 'User not found.' } };
  if (!isSameTenant(tenant, user)) return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };

  const filter = {
    userId: user.email.toLowerCase(),
    ...(tenant.collegeId && !tenant.isSuperAdmin
      ? { $or: [{ college_id: tenant.collegeId }, { college_id: { $exists: false } }] }
      : {}),
  };
  const sessions = await UserSession.find(filter)
    .select('-tokenHash -refreshTokenHash -revokedRefreshTokenHashes')
    .sort({ lastActive: -1 })
    .lean();

  return {
    status: 200,
    body: {
      success: true,
      count: sessions.length,
      sessions: sessions.map((s) => ({
        id: s._id.toString(),
        device: s.device,
        location: s.location || 'Unknown',
        auth_method: s.auth_method || 'password',
        college_id: s.college_id || null,
        lastActive: s.lastActive,
        created_at: s.created_at,
        expiry: s.expiry,
      })),
    },
  };
}

async function revokeUserSessions({ id, sessionId = null, reason = '', tenant, actorEmail, callerRole, ip = '0.0.0.0' }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid user ID.' } };
  const target = await User.findById(id, 'email role college college_id').lean();
  if (!target) return { status: 404, body: { detail: 'User not found.' } };
  if (!isSameTenant(tenant, target)) return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };

  const hier = assertHierarchyAllowed(callerRole, target.role, true);
  if (!hier.ok && target.email.toLowerCase() !== actorEmail.toLowerCase()) {
    return { status: 403, body: { detail: hier.detail } };
  }

  const filter = {
    userId: target.email.toLowerCase(),
    ...(sessionId && mongoose.Types.ObjectId.isValid(sessionId) ? { _id: sessionId } : {}),
    ...(tenant.collegeId && !tenant.isSuperAdmin ? { $or: [{ college_id: tenant.collegeId }, { college_id: { $exists: false } }] } : {}),
  };

  const res = await UserSession.deleteMany(filter);
  await auditService.log('USER_SESSIONS_REVOKED', actorEmail, callerRole, {
    target_email: target.email,
    session_id: sessionId || 'all_institutional',
    revoked_count: res.deletedCount,
    reason: String(reason || 'Revoked by administrator').slice(0, 300),
    college_id: tenant.collegeId || null,
  }, ip, { module: 'SECURITY', entityId: id, collegeId: tenant.collegeId || null });

  return {
    status: 200,
    body: { success: true, revoked_count: res.deletedCount, message: `Revoked ${res.deletedCount} institutional session(s).` },
  };
}

async function transitionMembershipStatus({ id, targetStatus, reason = '', academicOverride = null, tenant, actorEmail, callerRole, ip = '0.0.0.0' }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid user ID.' } };
  const target = await User.findById(id);
  if (!target) return { status: 404, body: { detail: 'User not found.' } };
  if (!isSameTenant(tenant, target)) return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };
  if (target.email.toLowerCase() === String(actorEmail || '').toLowerCase()) {
    return { status: 400, body: { detail: 'Cannot alter your own institutional status.' } };
  }
  const hier = assertHierarchyAllowed(callerRole, target.role, false);
  if (!hier.ok) return { status: 403, body: { detail: hier.detail } };

  if (targetStatus === 'archived') {
    const deps = await inspectUserDependencies(id, tenant);
    if (!deps.safeToArchive) {
      return { status: 409, body: { detail: 'Close active teaching/attendance sessions before archiving this user.', dependencies: deps.summary } };
    }
  }

  const outcome = await applyMembershipTransition(target, tenant, targetStatus, { actorEmail, reason, academicOverride });
  if (!outcome.ok) return { status: outcome.status || 409, body: { detail: outcome.detail } };

  const eventMap = {
    suspended: DOMAIN_EVENTS.MEMBERSHIP_SUSPENDED,
    active: outcome.previous_status === 'archived' ? DOMAIN_EVENTS.MEMBERSHIP_RESTORED : DOMAIN_EVENTS.MEMBERSHIP_REACTIVATED,
    archived: DOMAIN_EVENTS.MEMBERSHIP_ARCHIVED,
  };
  await auditService.log(`MEMBERSHIP_${targetStatus.toUpperCase()}`, actorEmail, callerRole, {
    target_email: target.email,
    previous_status: outcome.previous_status,
    new_status: outcome.new_status,
    multi_institution_preserved: outcome.multi_institution_preserved,
    reason: String(reason || '').slice(0, 300),
    college_id: tenant.collegeId || null,
  }, ip, { module: 'ADMIN', entityId: id, collegeId: tenant.collegeId || null });

  if (eventMap[targetStatus]) {
    publishUserEvent(eventMap[targetStatus], {
      collegeId: tenant.collegeId || null,
      actorEmail,
      userId: id,
      targetEmails: [target.email],
      summary: { previous_status: outcome.previous_status, new_status: outcome.new_status },
    });
  }

  return {
    status: 200,
    body: {
      success: true,
      id,
      membership_status: outcome.new_status,
      account_status: outcome.global_account_status,
      previous_status: outcome.previous_status,
      multi_institution_preserved: outcome.multi_institution_preserved,
    },
  };
}

async function assignOrRevokeRole({ id, mode = 'assign', body, tenant, actorEmail, callerRole, ip = '0.0.0.0' }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid user ID.' } };
  const target = await User.findById(id);
  if (!target) return { status: 404, body: { detail: 'User not found.' } };
  if (!isSameTenant(tenant, target)) return { status: 403, body: { detail: 'Forbidden.' } };
  if (target.email.toLowerCase() === String(actorEmail || '').toLowerCase()) {
    return { status: 403, body: { detail: 'Forbidden: Self-escalation or self-role mutation is blocked.' } };
  }

  const { role, custom_role, department_scope, campus_scope, permissions_override, fallback_role = 'student' } = body || {};
  const callerPerms = new Set(ROLE_PERMISSIONS[String(callerRole).toLowerCase()] || []);
  const targetCollegeId = tenant?.collegeId ? String(tenant.collegeId) : (target.college_id ? String(target.college_id) : null);
  const institutions = Array.isArray(target.institutions) ? [...target.institutions] : [];
  let instIdx = targetCollegeId ? institutions.findIndex((i) => String(i.college_id) === targetCollegeId) : -1;

  if (mode === 'revoke') {
    const revokingRole = role ? String(role).trim().toLowerCase() : null;
    if (target.role === 'admin' && (!revokingRole || revokingRole === 'admin')) {
      const otherAdmins = await User.countDocuments(buildTenantUserFilter(tenant, { role: 'admin', account_status: 'active', _id: { $ne: target._id } }));
      if (otherAdmins === 0) {
        return { status: 409, body: { detail: "Cannot revoke role from the institution's final active administrator." } };
      }
    }
    const cleanFallback = INSTITUTIONAL_USER_ROLES.includes(String(fallback_role).toLowerCase()) && String(fallback_role).toLowerCase() !== 'admin'
      ? String(fallback_role).toLowerCase()
      : 'staff';

    if (instIdx >= 0) {
      const m = institutions[instIdx];
      const existingRoles = new Set([
        ...(m.role ? [String(m.role).toLowerCase()] : []),
        ...(Array.isArray(m.roles) ? m.roles.map((r) => String(r).toLowerCase()) : []),
      ]);
      if (revokingRole) existingRoles.delete(revokingRole);
      else existingRoles.clear();

      if (existingRoles.size > 0) {
        const remaining = Array.from(existingRoles);
        m.roles = remaining;
        m.role = remaining[0];
        if (!revokingRole || revokingRole === target.role) {
          target.role = remaining[0];
        }
      } else {
        m.roles = [];
        m.status = 'revoked';
      }
      m.updated_at = new Date();
      m.updated_by = actorEmail;
      target.institutions = institutions;
    }

    if (custom_role && target.custom_role === custom_role) {
      target.custom_role = null;
    } else if ((!revokingRole || revokingRole === target.role) && instIdx === -1) {
      target.role = cleanFallback;
    }
    if (Array.isArray(body?.revoke_permissions)) {
      const revokeSet = new Set(body.revoke_permissions.map(String));
      target.permissions_override = (target.permissions_override || []).filter((p) => !revokeSet.has(p));
    }
  } else {
    let assignedRole = null;
    if (role !== undefined) {
      const nextRole = String(role).trim().toLowerCase();
      if (callerRole !== 'super_admin' && ['super_admin', 'admin'].includes(nextRole) && target.role !== nextRole) {
        return { status: 403, body: { detail: 'Forbidden: Institutional admins cannot grant admin or super_admin roles.' } };
      }
      if (!INSTITUTIONAL_USER_ROLES.includes(nextRole) && callerRole !== 'super_admin') {
        return { status: 400, body: { detail: `Unsupported role "${nextRole}".` } };
      }
      if (target.role === 'admin' && nextRole !== 'admin' && !body?.add_role) {
        const otherAdmins = await User.countDocuments(buildTenantUserFilter(tenant, { role: 'admin', account_status: 'active', _id: { $ne: target._id } }));
        if (otherAdmins === 0) return { status: 409, body: { detail: "Cannot demote the institution's final active administrator." } };
      }
      assignedRole = nextRole;
      if (!body?.add_role) {
        target.role = nextRole;
      }
    }
    if (custom_role !== undefined) target.custom_role = custom_role ? String(custom_role).trim() : null;
    if (department_scope !== undefined) target.department_scope = department_scope ? String(department_scope).trim() : null;
    if (campus_scope !== undefined) target.campus_scope = campus_scope ? String(campus_scope).trim() : null;
    if (Array.isArray(permissions_override)) {
      const forbidden = permissions_override.filter((p) => PLATFORM_PROTECTED_PERMISSIONS.has(p) || (callerRole !== 'super_admin' && !callerPerms.has(p)));
      if (forbidden.length > 0) {
        return { status: 403, body: { detail: `Forbidden: Cannot delegate unauthorised or platform permission(s): ${forbidden.join(', ')}` } };
      }
      target.permissions_override = [...new Set(permissions_override.map(String))];
    }

    if (targetCollegeId && (assignedRole || custom_role !== undefined || Array.isArray(permissions_override))) {
      if (instIdx === -1) {
        institutions.push({
          college_id: targetCollegeId,
          college_name: tenant?.collegeName || target.college || '',
          role: assignedRole || target.role,
          roles: [assignedRole || target.role],
          custom_role: target.custom_role || null,
          permissions_override: target.permissions_override || [],
          department_scope: target.department_scope || null,
          campus_scope: target.campus_scope || null,
          status: 'active',
          joined_at: new Date(),
          updated_at: new Date(),
          updated_by: actorEmail,
        });
      } else {
        const m = institutions[instIdx];
        const roleSet = new Set([
          ...(m.role ? [String(m.role).toLowerCase()] : []),
          ...(Array.isArray(m.roles) ? m.roles.map((r) => String(r).toLowerCase()) : []),
        ]);
        if (assignedRole) {
          roleSet.add(assignedRole);
          if (!body?.add_role) m.role = assignedRole;
          else m.role = m.role || assignedRole;
        }
        m.roles = Array.from(roleSet);
        m.status = 'active';
        if (custom_role !== undefined) m.custom_role = target.custom_role;
        if (Array.isArray(permissions_override)) m.permissions_override = target.permissions_override;
        if (department_scope !== undefined) m.department_scope = target.department_scope;
        if (campus_scope !== undefined) m.campus_scope = target.campus_scope;
        m.updated_at = new Date();
        m.updated_by = actorEmail;
      }
      target.institutions = institutions;
    }
  }

  const hasRemainingActiveMembership = Array.isArray(target.institutions) && target.institutions.some(
    (i) => i.status === 'active' && ((Array.isArray(i.roles) && i.roles.length > 0) || Boolean(i.role))
  );
  if (!(mode === 'revoke' && role && hasRemainingActiveMembership)) {
    target.permissions_changed_at = new Date();
  }
  target.version = (target.version || 1) + 1;
  await target.save();
  const revokingRoleLower = mode === 'revoke' && role ? String(role).trim().toLowerCase() : null;
  const revokeFilter = {
    userId: target.email.toLowerCase(),
    ...(tenant.collegeId && !tenant.isSuperAdmin ? { college_id: tenant.collegeId } : {}),
    ...(revokingRoleLower ? { active_role: revokingRoleLower } : {}),
  };
  if (process.env.NODE_ENV === 'test') {
    const doomed = await UserSession.find(revokeFilter).select('tokenHash').lean();
    if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
    for (const s of doomed) if (s.tokenHash) global._revokedTestTokens.add(s.tokenHash);
  }
  await UserSession.deleteMany(revokeFilter);

  const actionName = mode === 'revoke' ? 'USER_ROLE_REVOKED' : 'USER_ROLE_ASSIGNED';
  await auditService.log(actionName, actorEmail, callerRole, {
    target_email: target.email,
    role: target.role,
    custom_role: target.custom_role,
    department_scope: target.department_scope,
    campus_scope: target.campus_scope,
    college_id: tenant.collegeId || null,
  }, ip, { module: 'SECURITY', entityId: id, collegeId: tenant.collegeId || null });

  publishUserEvent(mode === 'revoke' ? DOMAIN_EVENTS.USER_ROLE_REVOKED : DOMAIN_EVENTS.USER_ROLE_ASSIGNED, {
    collegeId: tenant.collegeId || null,
    actorEmail,
    userId: id,
    targetEmails: [target.email],
    summary: { role: target.role, custom_role: target.custom_role },
  });

  return {
    status: 200,
    body: {
      success: true,
      user_id: id,
      role: target.role,
      custom_role: target.custom_role,
      department_scope: target.department_scope,
      campus_scope: target.campus_scope,
      permissions_override: target.permissions_override,
    },
  };
}

module.exports = {
  listUsers,
  getUserDetail,
  createUser,
  updateUserProfile,
  initiatePasswordRecovery,
  listUserSessions,
  revokeUserSessions,
  transitionMembershipStatus,
  assignOrRevokeRole,
};
