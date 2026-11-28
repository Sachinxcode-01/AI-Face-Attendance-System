'use strict';

const FeatureFlag = require('../../models/FeatureFlag');
const SystemAuditLog = require('../../models/SystemAuditLog');

async function listFlags() {
  return FeatureFlag.find().sort({ key: 1 }).lean();
}

async function isFlagEnabled(key, collegeCode = null) {
  const flag = await FeatureFlag.findOne({ key: String(key).toLowerCase().trim() }).lean();
  if (!flag) return false; // safe default
  const code = collegeCode ? String(collegeCode).toUpperCase().trim() : null;
  if (code && Array.isArray(flag.blocked_college_codes) && flag.blocked_college_codes.includes(code)) {
    return false;
  }
  if (code && Array.isArray(flag.allowed_college_codes) && flag.allowed_college_codes.includes(code)) {
    return true;
  }
  return Boolean(flag.enabled_globally);
}

async function upsertFlag({ key, description, enabled_globally, rollout_stage, allowed_college_codes, blocked_college_codes }, actorEmail) {
  const cleanKey = String(key || '').toLowerCase().trim();
  const update = {
    ...(description !== undefined ? { description: String(description) } : {}),
    ...(typeof enabled_globally === 'boolean' ? { enabled_globally } : {}),
    ...(rollout_stage ? { rollout_stage } : {}),
    ...(Array.isArray(allowed_college_codes) ? { allowed_college_codes: allowed_college_codes.map((c) => String(c).toUpperCase().trim()) } : {}),
    ...(Array.isArray(blocked_college_codes) ? { blocked_college_codes: blocked_college_codes.map((c) => String(c).toUpperCase().trim()) } : {}),
    updated_by: actorEmail || 'system',
  };

  const flag = await FeatureFlag.findOneAndUpdate(
    { key: cleanKey },
    { $set: update, $setOnInsert: { key: cleanKey } },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  await SystemAuditLog.create({
    actor_email: actorEmail || 'system',
    actor_role: 'super_admin',
    action: 'FEATURE_FLAG_UPDATED',
    resource: cleanKey,
    details: update,
  }).catch(() => {});

  return flag;
}

module.exports = { listFlags, isFlagEnabled, upsertFlag };
