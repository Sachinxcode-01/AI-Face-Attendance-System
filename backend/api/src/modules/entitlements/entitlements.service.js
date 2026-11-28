'use strict';

const College = require('../../models/College');
const { AuthorisationError, ResourceNotFoundError } = require('../../shared/errors/AppError');

const PLAN_ENTITLEMENTS = Object.freeze({
  pilot: {
    student_quota: 250,
    max_devices: 2,
    max_campuses: 1,
    ai_daily_quota: 500,
    white_label: false,
    sis_sync: false,
    sms_alerts: false,
    api_access: false,
    advanced_reports: true,
  },
  standard: {
    student_quota: 5000,
    max_devices: 25,
    max_campuses: 2,
    ai_daily_quota: 5000,
    white_label: false,
    sis_sync: true,
    sms_alerts: true,
    api_access: true,
    advanced_reports: true,
  },
  enterprise: {
    student_quota: null,
    max_devices: null,
    max_campuses: null,
    ai_daily_quota: null,
    white_label: true,
    sis_sync: true,
    sms_alerts: true,
    api_access: true,
    advanced_reports: true,
  },
});

function resolveEntitlements(college) {
  const plan = college?.subscription?.plan || 'pilot';
  const base = PLAN_ENTITLEMENTS[plan] || PLAN_ENTITLEMENTS.pilot;
  const overrides = college?.entitlement_overrides && typeof college.entitlement_overrides === 'object'
    ? college.entitlement_overrides
    : {};
  return {
    plan,
    status: college?.subscription?.status || 'trialing',
    ...base,
    ...overrides,
  };
}

function isFeatureEnabled(college, featureKey) {
  if (!college || college.is_active === false || college.lifecycle_status === 'suspended' || college.lifecycle_status === 'offboarded') {
    return false;
  }
  const entitlements = resolveEntitlements(college);
  return Boolean(entitlements[featureKey]);
}

async function getCollegeEntitlements(collegeIdentifier) {
  const college = await College.findOne({
    $or: [
      ...(String(collegeIdentifier).match(/^[0-9a-fA-F]{24}$/) ? [{ _id: collegeIdentifier }] : []),
      { code: String(collegeIdentifier).toUpperCase() },
    ],
  }).lean();
  if (!college) {
    throw new ResourceNotFoundError(`College ${collegeIdentifier} not found.`);
  }
  return {
    collegeCode: college.code,
    collegeName: college.name,
    entitlements: resolveEntitlements(college),
  };
}

function requireEntitlement(featureKey) {
  return async (req, res, next) => {
    try {
      if ((req.userRole || '').toLowerCase() === 'super_admin') return next();
      const cid = req.userCollegeId;
      if (!cid) return next(new AuthorisationError('Institution scope required for feature entitlement check.'));
      const college = await College.findById(cid).lean();
      if (!isFeatureEnabled(college, featureKey)) {
        return next(new AuthorisationError(`Your institution plan does not include [${featureKey}].`));
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = {
  PLAN_ENTITLEMENTS,
  resolveEntitlements,
  isFeatureEnabled,
  getCollegeEntitlements,
  requireEntitlement,
};
