'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const College = require('../../models/College');
const Department = require('../../models/Department');
const FacultyDepartmentAssignment = require('../../models/FacultyDepartmentAssignment');
const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const auditService = require('../../services/auditService');
const { isSameTenant } = require('../../utils/tenantScope');
const { emitAdminDomainEvent } = require('../admin/interconnection.service');

const FACULTY_ROLES = ['teacher', 'hod'];

function escapeRegex(val) {
  return String(val || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeDoc(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  if (plain._id) {
    plain.id = plain._id.toString();
    delete plain._id;
  }
  delete plain.__v;
  return plain;
}

function csvCell(val) {
  const s = String(val === null || val === undefined ? '' : val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Deterministic time parser supporting 24h ("09:00-11:00") and 12h ("09:00 AM - 10:30 AM").
 * Returns { startMinutes, endMinutes, durationMinutes }.
 */
function parseTimeSlotRange(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return { startMinutes: null, endMinutes: null, durationMinutes: 60 };
  const parts = timeStr.split(/\s*[-–to]+\s*/i).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return { startMinutes: null, endMinutes: null, durationMinutes: 60 };

  const parsePoint = (raw) => {
    const m = raw.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const mer = (m[3] || '').toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };

  const s = parsePoint(parts[0]);
  const e = parsePoint(parts[1]);
  if (s === null || e === null || e <= s) return { startMinutes: s, endMinutes: e, durationMinutes: 60 };
  return { startMinutes: s, endMinutes: e, durationMinutes: e - s };
}

function timeRangesOverlap(aStart, aEnd, bStart, bEnd) {
  if (aStart == null || aEnd == null || bStart == null || bEnd == null) return true;
  return aStart < bEnd && bStart < aEnd;
}

async function resolveCollegeContext(tenant) {
  if (!tenant?.collegeId && tenant?.collegeDoc?._id) {
    return { collegeId: tenant.collegeDoc._id, collegeIdStr: tenant.collegeDoc._id.toString(), collegeDoc: tenant.collegeDoc };
  }
  if (!tenant?.collegeId) return null;
  if (mongoose.Types.ObjectId.isValid(tenant.collegeId)) {
    const doc = tenant.collegeDoc || await College.findById(tenant.collegeId).lean();
    return { collegeId: new mongoose.Types.ObjectId(tenant.collegeId), collegeIdStr: String(tenant.collegeId), collegeDoc: doc };
  }
  const doc = await College.findOne({ code: String(tenant.collegeId).toUpperCase() }).lean();
  if (!doc) return null;
  return { collegeId: doc._id, collegeIdStr: doc._id.toString(), collegeDoc: doc };
}

async function assertFacultyInTenant(tenant, facultyIdentifier) {
  if (!facultyIdentifier) return { ok: false, status: 400, detail: 'faculty_user_id is required.' };
  let faculty = null;
  if (mongoose.Types.ObjectId.isValid(facultyIdentifier)) {
    faculty = await User.findById(facultyIdentifier);
  } else if (String(facultyIdentifier).includes('@')) {
    faculty = await User.findOne({ email: String(facultyIdentifier).trim().toLowerCase() });
  }
  if (!faculty) return { ok: false, status: 404, detail: 'Faculty member account not found.' };
  if (!FACULTY_ROLES.includes(String(faculty.role || '').toLowerCase())) {
    return { ok: false, status: 400, detail: 'Target account must hold a teaching/faculty role.' };
  }
  if (!isSameTenant(tenant, faculty)) {
    return { ok: false, status: 403, detail: 'Forbidden: Faculty member belongs to another institution.' };
  }
  return { ok: true, faculty };
}

/**
 * Projects active FacultyTeachingAssignment & FacultyDepartmentAssignment summaries onto
 * the denormalized User document so Teacher/Student portals remain synchronised while
 * preserving full assignment history.
 */
async function syncUserFacultySnapshot(facultyUserId, collegeId, opts = {}) {
  const session = opts?.session || null;
  const userQuery = User.findById(facultyUserId);
  if (session) userQuery.session(session);
  const user = await userQuery;
  if (!user) return null;

  const now = new Date();
  const deptQuery = FacultyDepartmentAssignment.find({ college_id: collegeId, faculty_user_id: user._id, status: 'active' }).lean();
  const assignQuery = FacultyTeachingAssignment.find({
    college_id: collegeId,
    faculty_user_id: user._id,
    status: 'active',
    effective_start_date: { $lte: now },
    $or: [{ effective_end_date: null }, { effective_end_date: { $gte: now } }],
  }).lean();
  if (session) {
    deptQuery.session(session);
    assignQuery.session(session);
  }
  const [activeDepts, activeAssigns] = await Promise.all([deptQuery, assignQuery]);

  const primaryDept = activeDepts.find((d) => d.is_primary) || activeDepts[0] || null;
  let resolvedDepartment = null;
  if (primaryDept?.department_id) {
    const dDocQuery = Department.findById(primaryDept.department_id, 'name').lean();
    if (session) dDocQuery.session(session);
    const dDoc = await dDocQuery;
    if (dDoc?.name) resolvedDepartment = dDoc.name;
  }
  user.department = resolvedDepartment;

  user.assigned_subjects = [...new Set(activeAssigns.map((a) => a.subject_name).filter(Boolean))];
  user.assigned_sections = [...new Set(activeAssigns.map((a) => a.section_name).filter(Boolean))];

  if (Array.isArray(user.institutions)) {
    const m = user.institutions.find((inst) => String(inst.college_id) === String(collegeId));
    if (m) {
      m.department = resolvedDepartment;
      m.updated_at = now;
    }
  }

  user.version = (user.version || 1) + 1;
  await user.save(session ? { session } : undefined);
  return user;
}

function withKeyLock(locksMap, key, fn) {
  const prev = locksMap.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => { });
  locksMap.set(key, tail);
  return next.finally(() => {
    if (locksMap.get(key) === tail) locksMap.delete(key);
  });
}

async function runWithOptionalTransaction(work) {
  let session = null;
  try {
    if (mongoose.connection?.readyState === 1 && typeof mongoose.startSession === 'function') {
      session = await mongoose.startSession();
      let result;
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return { usedTransaction: true, result };
    }
  } catch (err) {
    const msg = String(err?.message || '');
    const isUnsupported = err?.code === 20 || /transaction|replica set|mongos/i.test(msg);
    if (!isUnsupported) throw err;
  } finally {
    if (session) {
      await session.endSession().catch(() => { });
    }
  }
  return { usedTransaction: false, result: null };
}

async function logFacultyAuditAndEvent({ action, domainEvent, actorEmail, actorRole, ip, collegeId, entityId, details = {}, targetEmails = [] }) {
  await auditService.log(action, actorEmail || 'system', actorRole || 'admin', {
    ...details,
    college_id: collegeId ? String(collegeId) : undefined,
  }, ip, {
    module: 'FACULTY',
    entityId: entityId ? String(entityId) : undefined,
    collegeId: collegeId ? String(collegeId) : undefined,
  });

  if (domainEvent) {
    emitAdminDomainEvent(domainEvent, {
      collegeId: collegeId ? String(collegeId) : null,
      actorEmail,
      resourceType: 'faculty_assignment',
      resourceId: entityId ? String(entityId) : null,
      summary: { action, ...details },
      targetEmails,
    });
  }
}

module.exports = {
  FACULTY_ROLES,
  escapeRegex,
  serializeDoc,
  csvCell,
  parseTimeSlotRange,
  timeRangesOverlap,
  resolveCollegeContext,
  assertFacultyInTenant,
  syncUserFacultySnapshot,
  logFacultyAuditAndEvent,
  withKeyLock,
  runWithOptionalTransaction,
};
