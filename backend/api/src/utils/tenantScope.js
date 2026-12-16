'use strict';

const mongoose = require('mongoose');
const User = require('../models/User');
const College = require('../models/College');

/**
 * Resolve the authenticated user's authoritative institution scope from DB.
 * Never trusts frontend-supplied college identifiers for non-super_admin roles.
 */
async function resolveAdminTenant(req) {
  const role = String(req.userRole || '').toLowerCase();
  const isSuperAdmin = role === 'super_admin';

  if (isSuperAdmin && req.query?.college_id) {
    const requested = String(req.query.college_id).trim();
    const collegeDoc = mongoose.Types.ObjectId.isValid(requested)
      ? await College.findById(requested).lean()
      : await College.findOne({ $or: [{ code: requested.toUpperCase() }, { name: requested }] }).lean();
    if (collegeDoc) {
      return {
        isSuperAdmin: true,
        collegeId: collegeDoc._id.toString(),
        collegeCode: collegeDoc.code,
        collegeName: collegeDoc.name,
        collegeDoc,
      };
    }
  }

  const user = await User.findOne(
    { email: String(req.userEmail || '').toLowerCase() },
    'email college college_id department role institutions'
  ).lean();

  const effectiveCollegeId = req.userCollegeId || user?.college_id || null;
  let collegeDoc = null;
  if (effectiveCollegeId) {
    if (mongoose.Types.ObjectId.isValid(effectiveCollegeId)) {
      collegeDoc = await College.findById(effectiveCollegeId).lean();
    } else {
      collegeDoc = await College.findOne({
        $or: [{ code: String(effectiveCollegeId).toUpperCase() }, { name: effectiveCollegeId }],
      }).lean();
    }
  }
  if (!collegeDoc && !req.userCollegeId && user?.college) {
    collegeDoc = await College.findOne({
      $or: [{ name: user.college }, { code: String(user.college).toUpperCase() }],
    }).lean();
  }

  const collegeId = collegeDoc?._id?.toString() || (effectiveCollegeId ? String(effectiveCollegeId) : null);
  const collegeName = collegeDoc?.name || (!req.userCollegeId ? user?.college : null) || null;
  const collegeCode = collegeDoc?.code || null;

  return {
    isSuperAdmin,
    collegeId,
    collegeCode,
    collegeName,
    collegeDoc,
    user,
  };
}

/**
 * Build a MongoDB filter for User queries scoped to the caller's institution.
 * Super admins see all unless a specific tenant filter is active.
 */
function buildTenantUserFilter(tenant, extra = {}) {
  const filter = { ...extra };
  if (tenant.isSuperAdmin && !tenant.collegeId && !tenant.collegeName) {
    return filter;
  }
  const orClauses = [];
  if (tenant.collegeId) {
    orClauses.push({ college_id: tenant.collegeId });
    orClauses.push({ institutions: { $elemMatch: { college_id: tenant.collegeId, status: { $ne: 'revoked' } } } });
  }
  if (tenant.collegeName) orClauses.push({ college: tenant.collegeName });
  if (orClauses.length > 0) {
    filter.$and = filter.$and || [];
    filter.$and.push({ $or: orClauses });
  } else if (!tenant.isSuperAdmin) {
    // Fail closed: non-super_admin without an institution scope must not see all tenants' data
    filter._id = null;
  }
  return filter;
}

/**
 * Check whether a target user/record belongs to the caller's institution.
 */
function isSameTenant(tenant, target) {
  if (tenant.isSuperAdmin) return true;
  if (!target) return false;
  // Fail closed: non-super_admin without an institution scope cannot access arbitrary records
  if (!tenant.collegeId && !tenant.collegeName) return false;
  const targetCid = target.college_id ? String(target.college_id) : null;
  const targetCname = target.college ? String(target.college) : null;
  if (tenant.collegeId && targetCid && targetCid === tenant.collegeId) return true;
  if (tenant.collegeId && Array.isArray(target.institutions)) {
    const hasInst = target.institutions.some(
      (inst) => inst && String(inst.college_id) === tenant.collegeId && inst.status !== 'revoked'
    );
    if (hasInst) return true;
  }
  if (tenant.collegeName && targetCname && targetCname.toLowerCase() === tenant.collegeName.toLowerCase()) return true;
  return false;
}

module.exports = {
  resolveAdminTenant,
  buildTenantUserFilter,
  isSameTenant,
};
