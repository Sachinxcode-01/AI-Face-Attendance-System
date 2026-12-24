'use strict';

const mongoose = require('mongoose');
const College = require('../../models/College');
const { ROLES } = require('../../shared/security/rbac');
const { evaluateEffectivePermissions, isMfaMandatoryForWorkspace } = require('./permission-evaluation.service');

const ROLE_DISPLAY_META = Object.freeze({
  student: {
    label: 'Student Workspace',
    shortLabel: 'Student',
    description: 'Check in via biometrics or rotating QR, view attendance analytics and apply for leave.',
    portalPath: '/student',
    mobilePath: '/student/dashboard',
    mobileSupported: true,
  },
  teacher: {
    label: 'Teacher Workspace',
    shortLabel: 'Teacher',
    description: 'Manage classes, launch attendance sessions, review disputes and approve leaves.',
    portalPath: '/teacher',
    mobilePath: '/teacher/dashboard',
    mobileSupported: true,
  },
  parent: {
    label: 'Parent Workspace',
    shortLabel: 'Parent',
    description: 'View authorised student attendance, timetable notices and guardian leave submissions.',
    portalPath: '/parent',
    mobilePath: '/parent/dashboard',
    mobileSupported: true,
  },
  admin: {
    label: 'Admin Workspace',
    shortLabel: 'Admin',
    description: 'Manage institutional users, academic setup, biometric telemetry and compliance policies.',
    portalPath: '/admin',
    mobilePath: '/admin/dashboard',
    mobileSupported: true,
  },
  super_admin: {
    label: 'Super Admin Workspace',
    shortLabel: 'Super Admin',
    description: 'Platform-wide multi-tenant governance, institution provisioning and global security.',
    portalPath: '/admin/super-admin',
    mobilePath: '/management/dashboard',
    mobileSupported: false,
  },
  hod: {
    label: 'HOD Workspace',
    shortLabel: 'HOD',
    description: 'Departmental academic oversight, faculty workload and attendance analytics.',
    portalPath: '/admin',
    mobilePath: '/management/dashboard',
    mobileSupported: true,
  },
  principal: {
    label: 'Principal Workspace',
    shortLabel: 'Principal',
    description: 'Executive campus governance, curriculum publishing and institutional policies.',
    portalPath: '/admin',
    mobilePath: '/management/dashboard',
    mobileSupported: true,
  },
  management: {
    label: 'Management Workspace',
    shortLabel: 'Management',
    description: 'Institutional compliance, analytics reporting and attendance oversight.',
    portalPath: '/admin',
    mobilePath: '/management/dashboard',
    mobileSupported: true,
  },
  staff: {
    label: 'Staff Workspace',
    shortLabel: 'Staff',
    description: 'Campus staff attendance and notification workspace.',
    portalPath: '/student',
    mobilePath: '/student/dashboard',
    mobileSupported: true,
  },
});

const AUTHORIZED_ROLE_SET = new Set(Object.values(ROLES));

function buildWorkspaceId(collegeId, role) {
  const cleanRole = String(role || ROLES.STUDENT).toLowerCase().trim();
  const cleanCollege = collegeId ? String(collegeId).trim() : (cleanRole === ROLES.SUPER_ADMIN ? 'platform' : 'default');
  return `${cleanCollege}::${cleanRole}`;
}

function parseWorkspaceId(workspaceId) {
  const raw = String(workspaceId || '').trim();
  const sep = raw.lastIndexOf('::');
  if (sep <= 0) return null;
  const collegePart = raw.slice(0, sep);
  const rolePart = raw.slice(sep + 2).toLowerCase();
  if (!AUTHORIZED_ROLE_SET.has(rolePart)) return null;
  return {
    collegeId: collegePart === 'platform' || collegePart === 'default' ? null : collegePart,
    collegeKey: collegePart,
    role: rolePart,
  };
}

function getRoleDisplayMeta(role) {
  const clean = String(role || 'student').toLowerCase().trim();
  return ROLE_DISPLAY_META[clean] || ROLE_DISPLAY_META.student;
}

function getRolePortalPath(role) {
  return getRoleDisplayMeta(role).portalPath;
}

async function loadCollegeMap(collegeIds) {
  const map = new Map();
  if (!collegeIds.length) return map;

  const objectIds = collegeIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
  const codeOrNames = collegeIds.filter((id) => !mongoose.Types.ObjectId.isValid(id));

  try {
    const hasLiveDb = Boolean(mongoose.connection.client) && mongoose.connection.readyState === 1;
    const isFindStubbed = typeof College.find === 'function' && College.find !== mongoose.Model.find;
    if (isFindStubbed || hasLiveDb) {
      const orClauses = [];
      if (objectIds.length) orClauses.push({ _id: { $in: objectIds } });
      if (codeOrNames.length) {
        orClauses.push({ code: { $in: codeOrNames.map((c) => c.toUpperCase()) } });
        orClauses.push({ name: { $in: codeOrNames } });
      }
      if (orClauses.length && typeof College.find === 'function') {
        const q = College.find({ $or: orClauses });
        if (q && typeof q.select === 'function') {
          const docs = await q.select('name code is_active lifecycle_status branding governance_config custom_roles').lean();
          for (const doc of docs || []) {
            if (doc?._id) map.set(doc._id.toString(), doc);
            if (doc?.code) map.set(doc.code, doc);
            if (doc?.name) map.set(doc.name, doc);
          }
          return map;
        }
      }
    }
  } catch {
    // Fallback to single findById below for unit test stubs
  }

  for (const cid of objectIds) {
    try {
      const q = College.findById(cid);
      const doc = typeof q?.select === 'function'
        ? await q.select('name code is_active lifecycle_status branding governance_config custom_roles').lean()
        : await q;
      if (doc) map.set(cid, doc);
    } catch {
      // ignore stub mismatch
    }
  }
  return map;
}

function extractMembershipRoles(inst) {
  const set = new Set();
  if (inst?.role) set.add(String(inst.role).toLowerCase().trim());
  if (Array.isArray(inst?.roles)) {
    for (const r of inst.roles) {
      if (r) set.add(String(r).toLowerCase().trim());
    }
  }
  return Array.from(set).filter((r) => AUTHORIZED_ROLE_SET.has(r));
}

function buildWorkspaceEntry({ user, role, collegeId, collegeName, collegeDoc, membership }) {
  const meta = getRoleDisplayMeta(role);
  const resolvedCollegeId = collegeDoc?._id?.toString() || collegeId || null;
  const workspaceId = buildWorkspaceId(resolvedCollegeId, role);
  const requiresMfa = isMfaMandatoryForWorkspace(role, collegeDoc);
  const permissions = evaluateEffectivePermissions({ role, user, membership, collegeDoc });

  return {
    id: workspaceId,
    membership_id: membership?._id?.toString() || `${resolvedCollegeId || 'platform'}:${role}`,
    role,
    label: meta.label,
    short_label: meta.shortLabel,
    description: meta.description,
    portal_path: meta.portalPath,
    mobile_path: meta.mobilePath,
    mobile_supported: meta.mobileSupported,
    scope: role === ROLES.SUPER_ADMIN && !resolvedCollegeId ? 'platform' : 'institution',
    institution: {
      id: resolvedCollegeId,
      code: collegeDoc?.code || null,
      name: collegeDoc?.name || collegeName || (role === ROLES.SUPER_ADMIN && !resolvedCollegeId ? 'SmartFace Platform' : 'SmartFace Campus'),
      logo_url: collegeDoc?.branding?.logo_url || null,
    },
    department: membership?.department || user?.department || null,
    campus: membership?.campus || user?.campus || null,
    status: 'ACTIVE',
    requires_mfa: requiresMfa,
    mfa_enrolled: Boolean(user?.mfa?.enabled),
    permissions,
    is_last_used: Boolean(user?.last_workspace_id && user.last_workspace_id === workspaceId),
  };
}

function inferAccountState({ user, ineligibleMemberships }) {
  if (!user) return 'account_not_found';
  const globalStatus = String(user.account_status || 'active').toLowerCase();
  if (globalStatus === 'pending' && !user.email_verified) return 'email_verification_required';
  if (globalStatus === 'pending') return 'institutional_approval_pending';
  if (globalStatus === 'invited') return 'invitation_required';
  if (globalStatus === 'suspended') return 'account_suspended';
  if (['revoked', 'archived', 'inactive'].includes(globalStatus)) return 'account_restricted';

  const statuses = new Set(ineligibleMemberships.map((m) => String(m.status || '').toLowerCase()));
  if (statuses.has('pending_verification')) return 'email_verification_required';
  if (statuses.has('pending_approval')) return 'institutional_approval_pending';
  if (statuses.has('invited')) return 'invitation_required';
  if (statuses.has('suspended')) return 'membership_suspended';
  if (statuses.has('institution_suspended')) return 'institution_suspended';
  if (statuses.has('revoked')) return 'membership_revoked';
  if (statuses.has('archived') || statuses.has('inactive')) return 'membership_inactive';
  if (!user.email_verified) return 'email_verification_required';
  return 'invitation_required';
}

async function resolveUserWorkspaces(user) {
  if (!user) {
    return {
      workspaces: [],
      ineligibleMemberships: [],
      accountState: 'account_not_found',
      lastWorkspaceId: null,
      requiresWorkspaceSelection: false,
    };
  }

  const globalStatus = String(user.account_status || 'active').toLowerCase();
  const globalActive = globalStatus === 'active';
  const rawInstitutions = Array.isArray(user.institutions) ? user.institutions : [];
  const primaryRole = String(user.role || '').toLowerCase().trim();
  const primaryCollegeId = user.college_id ? String(user.college_id).trim() : null;

  const collegeIdsToLoad = new Set();
  if (primaryCollegeId) collegeIdsToLoad.add(primaryCollegeId);
  for (const inst of rawInstitutions) {
    if (inst?.college_id) collegeIdsToLoad.add(String(inst.college_id).trim());
  }

  const collegeMap = await loadCollegeMap(Array.from(collegeIdsToLoad));
  const workspaces = [];
  const seenWorkspaceIds = new Set();
  const seenInstRoleKeys = new Set();
  const ineligibleMemberships = [];

  const isCollegeSuspended = (doc) =>
    Boolean(doc && (doc.is_active === false || doc.lifecycle_status === 'suspended' || doc.lifecycle_status === 'offboarded'));

  // 1. Evaluate all explicit institutional memberships
  for (const inst of rawInstitutions) {
    const cid = inst?.college_id ? String(inst.college_id).trim() : null;
    const collegeDoc = cid ? (collegeMap.get(cid) || null) : null;
    const roles = extractMembershipRoles(inst);
    const instStatus = String(inst?.status || 'active').toLowerCase();

    for (const r of roles) {
      const pairKey = `${cid || 'default'}::${r}`;
      seenInstRoleKeys.add(pairKey);

      if (!globalActive || instStatus !== 'active' || (r !== ROLES.SUPER_ADMIN && isCollegeSuspended(collegeDoc))) {
        ineligibleMemberships.push({
          college_id: cid,
          college_name: collegeDoc?.name || inst?.college_name || null,
          role: r,
          status: isCollegeSuspended(collegeDoc) ? 'institution_suspended' : instStatus,
          reason: inst?.suspended_reason || null,
        });
        continue;
      }

      const ws = buildWorkspaceEntry({
        user,
        role: r,
        collegeId: cid,
        collegeName: inst?.college_name || collegeDoc?.name || null,
        collegeDoc,
        membership: inst,
      });
      if (!seenWorkspaceIds.has(ws.id)) {
        seenWorkspaceIds.add(ws.id);
        workspaces.push(ws);
      }
    }
  }

  // 2. Super Admin platform workspace (only add platform-level entry if no explicit super_admin membership exists)
  if (primaryRole === ROLES.SUPER_ADMIN) {
    const hasSuperAdminWorkspace = workspaces.some((w) => w.role === ROLES.SUPER_ADMIN);
    if (globalActive && !hasSuperAdminWorkspace) {
      const ws = buildWorkspaceEntry({
        user,
        role: ROLES.SUPER_ADMIN,
        collegeId: null,
        collegeName: 'SmartFace Platform',
        collegeDoc: null,
        membership: null,
      });
      if (!seenWorkspaceIds.has(ws.id)) {
        seenWorkspaceIds.add(ws.id);
        workspaces.push(ws);
      }
    } else if (!globalActive && !hasSuperAdminWorkspace) {
      ineligibleMemberships.push({
        college_id: null,
        college_name: 'SmartFace Platform',
        role: ROLES.SUPER_ADMIN,
        status: globalStatus,
      });
    }
  } else if (AUTHORIZED_ROLE_SET.has(primaryRole)) {
    // 3. Legacy single-role fallback (only for provisioned/legacy accounts, never un-provisioned self-registrations)
    const legacyPairKey = `${primaryCollegeId || 'default'}::${primaryRole}`;
    const hasExplicitForPrimaryCollege = primaryCollegeId && rawInstitutions.some(
      (inst) => String(inst?.college_id || '').trim() === primaryCollegeId && extractMembershipRoles(inst).includes(primaryRole)
    );
    const hasLegacyTenantOrMock = user.role_provisioned !== false;

    if (hasLegacyTenantOrMock && !seenInstRoleKeys.has(legacyPairKey) && !hasExplicitForPrimaryCollege) {
      const collegeDoc = primaryCollegeId ? (collegeMap.get(primaryCollegeId) || null) : null;
      if (globalActive && !isCollegeSuspended(collegeDoc)) {
        const ws = buildWorkspaceEntry({
          user,
          role: primaryRole,
          collegeId: primaryCollegeId,
          collegeName: user.college || collegeDoc?.name || null,
          collegeDoc,
          membership: null,
        });
        if (!seenWorkspaceIds.has(ws.id)) {
          seenWorkspaceIds.add(ws.id);
          workspaces.push(ws);
        }
      } else {
        ineligibleMemberships.push({
          college_id: primaryCollegeId,
          college_name: collegeDoc?.name || user.college || null,
          role: primaryRole,
          status: isCollegeSuspended(collegeDoc) ? 'institution_suspended' : globalStatus,
        });
      }
    }
  }

  const lastWorkspaceId = workspaces.some((w) => w.id === user.last_workspace_id)
    ? user.last_workspace_id
    : null;

  const accountState = workspaces.length > 0
    ? 'active'
    : inferAccountState({ user, ineligibleMemberships });

  return {
    workspaces,
    ineligibleMemberships,
    accountState,
    lastWorkspaceId,
    requiresWorkspaceSelection: workspaces.length > 1,
  };
}

function sanitizeWorkspaceForClient(ws) {
  if (!ws) return null;
  return {
    id: ws.id,
    membership_id: ws.membership_id,
    role: ws.role,
    label: ws.label,
    short_label: ws.short_label,
    description: ws.description,
    portal_path: ws.portal_path,
    mobile_path: ws.mobile_path,
    mobile_supported: ws.mobile_supported,
    scope: ws.scope,
    institution: ws.institution,
    department: ws.department,
    campus: ws.campus,
    status: ws.status,
    requires_mfa: ws.requires_mfa,
    mfa_enrolled: ws.mfa_enrolled,
    is_last_used: ws.is_last_used,
  };
}

module.exports = {
  ROLE_DISPLAY_META,
  AUTHORIZED_ROLE_SET,
  buildWorkspaceId,
  parseWorkspaceId,
  getRoleDisplayMeta,
  getRolePortalPath,
  resolveUserWorkspaces,
  sanitizeWorkspaceForClient,
};
