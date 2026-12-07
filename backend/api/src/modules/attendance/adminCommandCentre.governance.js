'use strict';

const mongoose = require('mongoose');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const AttendanceAnomaly = require('../../models/AttendanceAnomaly');
const AttendanceReconciliation = require('../../models/AttendanceReconciliation');
const AttendanceFinalisationLock = require('../../models/AttendanceFinalisationLock');
const AttendanceAuditLog = require('../../models/AttendanceAuditLog');
const auditService = require('../../services/auditService');
const { DOMAIN_EVENTS, emitAdminDomainEvent } = require('../admin/interconnection.service');
const { emitStreamEvent } = require('./attendance.events');
const {
  ok,
  fail,
  requireTenantCollegeId,
  buildSessionTenantFilter,
  getSessionForTenant,
  resolveEligibleStudentsForSession,
  emitAttendanceSideEffects,
  normalizeManualStatus,
  getEffectiveSessionStatus,
  randomReceipt,
} = require('./adminCommandCentre.helpers');

async function runWithOptionalTransaction(work) {
  let dbSession = null;
  try {
    if (mongoose.connection?.readyState === 1 && typeof mongoose.startSession === 'function') {
      dbSession = await mongoose.startSession();
      await dbSession.withTransaction(async () => {
        await work(dbSession);
      });
      return true;
    }
  } catch (txErr) {
    if (!(txErr?.code === 20 || /transaction|replica set|mongos/i.test(String(txErr?.message || '')))) {
      throw txErr;
    }
  } finally {
    if (dbSession) await dbSession.endSession().catch(() => {});
  }
  return false;
}

// ─── Anomaly Detection & Resolution ──────────────────────────────────────
async function scanAttendanceAnomalies(tenant, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const collegeId = tenant.collegeId || 'default';
  const sessionFilter = await buildSessionTenantFilter(tenant);
  const recentSessions = await Session.find(sessionFilter).sort({ start_time: -1 }).limit(150).lean();
  const sessionIds = recentSessions.map((s) => s._id.toString());

  const [records, lowConfidenceRecords] = await Promise.all([
    sessionIds.length ? Attendance.find({ session_id: { $in: sessionIds }, is_voided: { $ne: true } }, 'session_id student_email verified_by confidence').lean() : [],
    Attendance.find({
      ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}),
      verified_by: 'face',
      confidence: { $lt: 0.72, $ne: null },
      is_voided: { $ne: true },
      timestamp: { $gte: new Date(Date.now() - 14 * 86400000) },
    }, 'session_id student_email subject department confidence timestamp').limit(50).lean(),
  ]);

  const recordsBySession = new Map();
  for (const r of records) {
    if (!recordsBySession.has(r.session_id)) recordsBySession.set(r.session_id, []);
    recordsBySession.get(r.session_id).push(r);
  }

  const nowMs = Date.now();
  const candidates = [];

  for (const s of recentSessions) {
    const idStr = s._id.toString();
    const effStatus = getEffectiveSessionStatus(s);
    const sessRecords = recordsBySession.get(idStr) || [];

    // 1. Unclosed expired active sessions
    const durMins = Number(s.duration_minutes || 60) + Number(s.extended_minutes || 0);
    const expiryMs = s.expires_at ? new Date(s.expires_at).getTime() : (s.start_time ? new Date(s.start_time).getTime() + durMins * 60000 : Infinity);
    if (s.is_active && Number.isFinite(expiryMs) && nowMs - expiryMs > 15 * 60000) {
      candidates.push({
        fingerprint: `unclosed:${idStr}`,
        anomaly_type: 'unclosed_session',
        severity: 'high',
        session_id: idStr,
        subject: s.subject,
        department: s.department || null,
        section: s.section || null,
        summary: `Session "${s.subject}" remains active beyond scheduled end time.`,
        details: { expired_at: new Date(expiryMs).toISOString(), marked_count: sessRecords.length },
      });
    }

    // 2. Closed/finalised sessions with zero recorded attendance
    if (['closed', 'under_review', 'finalised'].includes(effStatus) && sessRecords.length === 0) {
      candidates.push({
        fingerprint: `zero_att:${idStr}`,
        anomaly_type: 'zero_attendance_session',
        severity: 'medium',
        session_id: idStr,
        subject: s.subject,
        department: s.department || null,
        section: s.section || null,
        summary: `Conducted session "${s.subject}" closed with 0 attendance records.`,
        details: { session_status: effStatus },
      });
    }

    // 3. Duplicate submission telemetry bursts
    if (Number(s.telemetry?.duplicate_attempts || 0) >= 3) {
      candidates.push({
        fingerprint: `dup_attempts:${idStr}`,
        anomaly_type: 'rapid_duplicate_attempts',
        severity: 'medium',
        session_id: idStr,
        subject: s.subject,
        department: s.department || null,
        section: s.section || null,
        summary: `${s.telemetry.duplicate_attempts} duplicate check-in attempts detected in "${s.subject}".`,
        details: { duplicate_attempts: s.telemetry.duplicate_attempts },
      });
    }

    // 4. Unrecorded eligible students on closed/under_review sessions
    if (['closed', 'under_review'].includes(effStatus) && sessRecords.length > 0) {
      const eligible = await resolveEligibleStudentsForSession(tenant, s);
      const eligibleCount = eligible.filter((e) => e.eligible).length;
      if (eligibleCount > sessRecords.length && (eligibleCount - sessRecords.length) / Math.max(1, eligibleCount) >= 0.3) {
        candidates.push({
          fingerprint: `unrecorded_gap:${idStr}`,
          anomaly_type: 'unrecorded_eligible_students',
          severity: 'high',
          session_id: idStr,
          subject: s.subject,
          department: s.department || null,
          section: s.section || null,
          summary: `${eligibleCount - sessRecords.length} of ${eligibleCount} eligible students unrecorded in "${s.subject}".`,
          details: { eligible_count: eligibleCount, recorded_count: sessRecords.length },
        });
      }
    }
  }

  // 5. Low confidence facial scans
  if (lowConfidenceRecords.length > 0) {
    const groupedBySession = new Map();
    for (const r of lowConfidenceRecords) {
      if (!groupedBySession.has(r.session_id)) groupedBySession.set(r.session_id, []);
      groupedBySession.get(r.session_id).push(r);
    }
    for (const [sid, list] of groupedBySession.entries()) {
      candidates.push({
        fingerprint: `low_conf:${sid}`,
        anomaly_type: 'low_confidence_burst',
        severity: list.length >= 3 ? 'high' : 'low',
        session_id: sid,
        subject: list[0].subject || 'Session',
        department: list[0].department || null,
        summary: `${list.length} facial scan(s) below 72% confidence recorded in "${list[0].subject || sid}".`,
        details: { count: list.length, student_emails: list.map((x) => x.student_email) },
      });
    }
  }

  let detectedNew = 0;
  for (const cand of candidates) {
    const res = await AttendanceAnomaly.findOneAndUpdate(
      { college_id: collegeId, fingerprint: cand.fingerprint },
      {
        $setOnInsert: {
          college_id: collegeId,
          fingerprint: cand.fingerprint,
          status: 'open',
          detected_at: new Date(),
          detected_by: actor.email,
        },
        $set: {
          anomaly_type: cand.anomaly_type,
          severity: cand.severity,
          session_id: cand.session_id,
          subject: cand.subject,
          department: cand.department,
          section: cand.section,
          summary: cand.summary,
          details: cand.details,
          updated_at: new Date(),
        },
      },
      { upsert: true, rawResult: true }
    );
    if (res?.lastErrorObject?.upserted) detectedNew++;
  }

  if (detectedNew > 0) {
    emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_ANOMALY_DETECTED, {
      collegeId,
      actorEmail: actor.email,
      resourceType: 'anomaly',
      summary: { detected_new: detectedNew, total_scanned: candidates.length },
    });
    emitStreamEvent(collegeId, { event: DOMAIN_EVENTS.ATTENDANCE_ANOMALY_DETECTED, detected_new: detectedNew });
  }

  const allOpen = await AttendanceAnomaly.find({ college_id: collegeId, status: { $in: ['open', 'acknowledged'] } })
    .sort({ severity: 1, detected_at: -1 })
    .limit(100)
    .lean();

  return ok({
    scanned_sessions: recentSessions.length,
    newly_detected: detectedNew,
    open_count: allOpen.length,
    anomalies: allOpen.map((a) => ({ ...a, id: a._id.toString() })),
  });
}

async function listAnomalies(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  const filter = { ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  if (query.severity && query.severity !== 'all') filter.severity = String(query.severity);

  const items = await AttendanceAnomaly.find(filter).sort({ detected_at: -1 }).limit(100).lean();
  return ok({ anomalies: items.map((a) => ({ ...a, id: a._id.toString() })) });
}

async function resolveAnomaly(tenant, id, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail('Invalid anomaly ID.');
  const status = ['acknowledged', 'resolved', 'dismissed'].includes(String(body.status || '').toLowerCase())
    ? String(body.status).toLowerCase()
    : 'resolved';
  const note = String(body.resolution_note || '').trim();
  if (status === 'resolved' && note.length < 3) {
    return fail('A resolution note (min 3 characters) is required.');
  }

  const updated = await AttendanceAnomaly.findOneAndUpdate(
    { _id: id, ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) },
    {
      $set: {
        status,
        resolution_note: note,
        resolved_by: actor.email,
        resolved_at: new Date(),
        updated_at: new Date(),
      },
    },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) return fail('Anomaly not found.', 404);

  await AttendanceAuditLog.create({
    actor_email: actor.email,
    college_id: updated.college_id,
    role: actor.role,
    action: 'ANOMALY_RESOLVED',
    target_resource: `anomaly:${id}`,
    details: { status, resolution_note: note },
    ip_address: actor.ip || '127.0.0.1',
  }).catch(() => {});

  return ok({ anomaly: { ...updated, id: updated._id.toString() } });
}

// ─── Reconciliation Workflow ──────────────────────────────────────────────
async function scanReconciliations(tenant) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const collegeId = tenant.collegeId || 'default';
  const sessionFilter = await buildSessionTenantFilter(tenant, { status: { $in: ['closed', 'under_review'] } });
  const sessions = await Session.find(sessionFilter).sort({ start_time: -1 }).limit(30).lean();

  let created = 0;
  for (const s of sessions) {
    const sid = s._id.toString();
    const [eligible, recorded] = await Promise.all([
      resolveEligibleStudentsForSession(tenant, s),
      Attendance.find({ session_id: sid, is_voided: { $ne: true } }, 'student_email status source confidence').lean(),
    ]);
    const recMap = new Map(recorded.map((r) => [r.student_email.toLowerCase(), r]));

    for (const item of eligible) {
      if (!item.eligible) continue;
      const email = item.student.email.toLowerCase();
      if (!recMap.has(email)) {
        const fp = `unrecorded:${sid}:${email}`;
        const res = await AttendanceReconciliation.findOneAndUpdate(
          { college_id: collegeId, fingerprint: fp },
          {
            $setOnInsert: {
              college_id: collegeId,
              fingerprint: fp,
              session_id: sid,
              student_email: email,
              subject: s.subject,
              section: s.section || '',
              discrepancy_type: 'unrecorded_eligible',
              detected_source_a: 'eligible_roster',
              status_a: 'Expected',
              detected_source_b: 'attendance_ledger',
              status_b: 'Unrecorded',
              status: 'pending',
              created_at: new Date(),
              updated_at: new Date(),
            },
          },
          { upsert: true, rawResult: true }
        );
        if (res?.lastErrorObject?.upserted) created++;
      }
    }
  }

  const items = await AttendanceReconciliation.find({ college_id: collegeId }).sort({ created_at: -1 }).limit(100).lean();
  return ok({ newly_flagged: created, reconciliations: items.map((i) => ({ ...i, id: i._id.toString() })) });
}

async function listReconciliations(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  const filter = { ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  const items = await AttendanceReconciliation.find(filter).sort({ created_at: -1 }).limit(100).lean();
  return ok({ reconciliations: items.map((i) => ({ ...i, id: i._id.toString() })) });
}

async function resolveReconciliation(tenant, id, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail('Invalid reconciliation ID.');

  const recItem = await AttendanceReconciliation.findOne({ _id: id, ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) });
  if (!recItem) return fail('Reconciliation item not found.', 404);
  if (['reconciled', 'rejected'].includes(recItem.status)) {
    return fail(`Reconciliation item already ${recItem.status}.`, 409);
  }

  const decision = String(body.action || 'reconcile').toLowerCase();
  const reason = String(body.reason || '').trim();
  if (reason.length < 5) return fail('Reconciliation reason (min 5 characters) is required.');

  const now = new Date();
  if (decision === 'reject') {
    recItem.status = 'rejected';
    recItem.resolution_reason = reason;
    recItem.reconciled_by = actor.email;
    recItem.reconciled_at = now;
    recItem.updated_at = now;
    recItem.audit_trail.push({ action: 'rejected', actor_email: actor.email, note: reason, timestamp: now });
    await recItem.save();
    return ok({ reconciliation: { ...recItem.toObject(), id: recItem._id.toString() } });
  }

  const normalizedStatus = normalizeManualStatus(body.resolved_status || 'Present');
  if (!normalizedStatus) return fail(`Invalid resolved_status "${body.resolved_status}".`);

  const { err: sErr, session } = await getSessionForTenant(tenant, recItem.session_id);
  if (sErr) return sErr;

  const existingAtt = await Attendance.findOne({ student_email: recItem.student_email, session_id: recItem.session_id });
  if (existingAtt && existingAtt.is_finalised && body.confirm_finalised_override !== true) {
    return fail('Underlying attendance record is finalised; explicit finalised override confirmation required.', 409);
  }

  const prevStatus = existingAtt ? existingAtt.status : 'Unrecorded';
  const savedAtt = await Attendance.findOneAndUpdate(
    {
      student_email: recItem.student_email,
      session_id: recItem.session_id,
      ...(body.confirm_finalised_override === true ? {} : { is_finalised: { $ne: true } }),
    },
    {
      $set: {
        college_id: tenant.collegeId || session.college_id || undefined,
        subject: session.subject,
        section: session.section || undefined,
        semester: session.semester || undefined,
        receipt_id: existingAtt?.receipt_id || randomReceipt('SF-RC'),
        status: normalizedStatus,
        verified_by: 'manual',
        source: 'correction',
        marked_by: actor.email,
        previous_status: prevStatus,
        reason,
        remarks: reason,
        is_voided: false,
        updated_at: now,
      },
      $inc: { version: 1 },
      $setOnInsert: { timestamp: now },
      $push: {
        edit_history: {
          previous_status: prevStatus,
          updated_status: normalizedStatus,
          actor_email: actor.email,
          reason: `Reconciliation: ${reason}`,
          source: 'correction',
          is_override: Boolean(existingAtt?.is_finalised),
          timestamp: now,
        },
      },
    },
    { upsert: true, returnDocument: 'after' }
  );

  if (!savedAtt) return fail('Record was finalised concurrently.', 409);

  recItem.status = 'reconciled';
  recItem.resolved_status = normalizedStatus;
  recItem.resolution_reason = reason;
  recItem.reconciled_by = actor.email;
  recItem.reconciled_at = now;
  recItem.attendance_id = savedAtt._id.toString();
  recItem.updated_at = now;
  recItem.audit_trail.push({ action: `reconciled:${normalizedStatus}`, actor_email: actor.email, note: reason, timestamp: now });
  await recItem.save();

  await emitAttendanceSideEffects({
    collegeId: tenant.collegeId || session.college_id,
    actor,
    record: savedAtt,
    prevStatus,
    newStatus: normalizedStatus,
    reason: `Reconciled: ${reason}`,
    source: 'correction',
    domainEvent: DOMAIN_EVENTS.ATTENDANCE_RECONCILED,
    auditAction: 'ATTENDANCE_RECONCILED',
    notifyStudent: true,
  });

  return ok({ reconciliation: { ...recItem.toObject(), id: recItem._id.toString() } });
}

// ─── Finalisation & Controlled Lock Reopening ─────────────────────────────
async function finaliseAttendanceScope(tenant, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const collegeId = tenant.collegeId || 'default';
  const scope = ['session', 'section', 'subject', 'date_range', 'academic_term', 'academic_year'].includes(body.scope)
    ? body.scope
    : 'session';
  const reason = String(body.reason || 'Institutional attendance period finalisation').trim();
  if (reason.length < 5) return fail('A reason (min 5 characters) is required for finalisation.');

  const sessFilter = await buildSessionTenantFilter(tenant, { status: { $nin: ['cancelled', 'archived'] } });
  const attFilter = { ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}), is_voided: { $ne: true } };

  if (scope === 'session') {
    if (!body.session_id || !mongoose.Types.ObjectId.isValid(body.session_id)) return fail('Valid session_id is required.');
    const { err: sErr } = await getSessionForTenant(tenant, body.session_id);
    if (sErr) return sErr;
    sessFilter._id = body.session_id;
    attFilter.session_id = String(body.session_id);
  } else {
    if (body.department) {
      sessFilter.department = String(body.department).trim();
      attFilter.department = String(body.department).trim();
    }
    if (body.section) {
      sessFilter.section = String(body.section).trim();
      attFilter.section = String(body.section).trim();
    }
    if (body.subject) {
      sessFilter.subject = String(body.subject).trim();
      attFilter.subject = String(body.subject).trim();
    }
    if (body.academic_year_id && mongoose.Types.ObjectId.isValid(body.academic_year_id)) {
      sessFilter.academic_year_id = body.academic_year_id;
      attFilter.academic_year_id = body.academic_year_id;
    }
    if (body.academic_term_id && mongoose.Types.ObjectId.isValid(body.academic_term_id)) {
      sessFilter.academic_term_id = body.academic_term_id;
      attFilter.academic_term_id = body.academic_term_id;
    }
    if (body.start_date || body.end_date) {
      const w = {};
      if (body.start_date) w.$gte = new Date(body.start_date);
      if (body.end_date) w.$lte = new Date(body.end_date);
      sessFilter.start_time = w;
      attFilter.timestamp = w;
    }
  }

  const matchingSessionIds = await Session.find(sessFilter).distinct('_id');
  if (matchingSessionIds.length === 0 && scope === 'session') return fail('Session not found.', 404);
  if (matchingSessionIds.length > 0 && scope !== 'session') {
    attFilter.session_id = { $in: matchingSessionIds.map((x) => x.toString()) };
  }

  const now = new Date();
  let lockedSessions = 0;
  let lockedRecords = 0;

  const execLock = async (dbSession) => {
    const opts = dbSession ? { session: dbSession } : {};
    const sRes = matchingSessionIds.length
      ? await Session.updateMany(
        { _id: { $in: matchingSessionIds }, status: { $nin: ['cancelled', 'archived', 'finalised'] } },
        { $set: { is_active: false, status: 'finalised', finalised_at: now, finalised_by: actor.email } },
        opts
      )
      : { modifiedCount: 0 };
    const aRes = await Attendance.updateMany(
      { ...attFilter, is_finalised: { $ne: true } },
      { $set: { is_finalised: true, finalised_at: now, finalised_by: actor.email, updated_at: now } },
      opts
    );
    lockedSessions = sRes.modifiedCount || 0;
    lockedRecords = aRes.modifiedCount || 0;
  };

  const usedTxn = await runWithOptionalTransaction(execLock);
  if (!usedTxn) await execLock(null);

  const lockDoc = await AttendanceFinalisationLock.create({
    college_id: collegeId,
    scope,
    scope_ref_id: body.session_id || null,
    academic_year_id: body.academic_year_id || null,
    academic_term_id: body.academic_term_id || null,
    department: body.department || null,
    section: body.section || null,
    subject: body.subject || null,
    start_date: body.start_date ? new Date(body.start_date) : null,
    end_date: body.end_date ? new Date(body.end_date) : null,
    status: 'finalised',
    locked_session_count: lockedSessions,
    locked_record_count: lockedRecords,
    locked_by: actor.email,
    locked_at: now,
    reason,
  });

  await auditService.log('ATTENDANCE_SCOPE_FINALISED', actor.email, actor.role, {
    lock_id: lockDoc._id.toString(),
    scope,
    locked_sessions: lockedSessions,
    locked_records: lockedRecords,
    reason,
    college_id: collegeId,
  }, actor.ip || '127.0.0.1', { module: 'ATTENDANCE', entityId: lockDoc._id.toString(), collegeId });

  emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_FINALISED, {
    collegeId,
    actorEmail: actor.email,
    resourceType: 'finalisation_lock',
    resourceId: lockDoc._id.toString(),
    summary: { scope, locked_sessions: lockedSessions, locked_records: lockedRecords },
  });
  emitStreamEvent(collegeId, { event: DOMAIN_EVENTS.ATTENDANCE_FINALISED, lock_id: lockDoc._id.toString(), scope });

  return ok({ lock: { ...lockDoc.toObject(), id: lockDoc._id.toString() } }, 201);
}

async function listFinalisationLocks(tenant) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  const locks = await AttendanceFinalisationLock.find(tenant.collegeId ? { college_id: tenant.collegeId } : {})
    .sort({ locked_at: -1 })
    .limit(50)
    .lean();
  return ok({ locks: locks.map((l) => ({ ...l, id: l._id.toString() })) });
}

async function reopenFinalisedLock(tenant, lockId, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  if (!mongoose.Types.ObjectId.isValid(lockId)) return fail('Invalid lock ID.');

  const reason = String(body.reason || '').trim();
  if (reason.length < 10) {
    return fail('A detailed justification (min 10 characters) is required to reopen finalised attendance.');
  }

  const lockDoc = await AttendanceFinalisationLock.findOne({
    _id: lockId,
    ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}),
  });
  if (!lockDoc) return fail('Finalisation lock not found.', 404);
  if (lockDoc.status === 'reopened') return fail('This finalisation lock has already been reopened.', 409);

  const now = new Date();
  const sessFilter = await buildSessionTenantFilter(tenant, { status: 'finalised' });
  const attFilter = { ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}), is_finalised: true };

  if (lockDoc.scope === 'session' && lockDoc.scope_ref_id) {
    sessFilter._id = lockDoc.scope_ref_id;
    attFilter.session_id = lockDoc.scope_ref_id;
  } else {
    if (lockDoc.department) { sessFilter.department = lockDoc.department; attFilter.department = lockDoc.department; }
    if (lockDoc.section) { sessFilter.section = lockDoc.section; attFilter.section = lockDoc.section; }
    if (lockDoc.subject) { sessFilter.subject = lockDoc.subject; attFilter.subject = lockDoc.subject; }
  }

  const execUnlock = async (dbSession) => {
    const opts = dbSession ? { session: dbSession } : {};
    await Session.updateMany(sessFilter, { $set: { status: 'under_review', is_active: false } }, opts);
    await Attendance.updateMany(attFilter, { $set: { is_finalised: false, updated_at: now } }, opts);
  };
  const usedTxn = await runWithOptionalTransaction(execUnlock);
  if (!usedTxn) await execUnlock(null);

  lockDoc.status = 'reopened';
  lockDoc.updated_at = now;
  lockDoc.unlock_history.push({ unlocked_by: actor.email, unlocked_at: now, reason });
  await lockDoc.save();

  await AttendanceAuditLog.create({
    actor_email: actor.email,
    college_id: lockDoc.college_id,
    role: actor.role,
    action: 'ATTENDANCE_REOPENED',
    target_resource: `lock:${lockId}`,
    details: { scope: lockDoc.scope, reason },
    ip_address: actor.ip || '127.0.0.1',
  }).catch(() => {});

  emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_REOPENED, {
    collegeId: lockDoc.college_id,
    actorEmail: actor.email,
    resourceType: 'finalisation_lock',
    resourceId: lockId,
    summary: { scope: lockDoc.scope, reason },
  });

  return ok({ lock: { ...lockDoc.toObject(), id: lockDoc._id.toString() } });
}

module.exports = {
  scanAttendanceAnomalies,
  listAnomalies,
  resolveAnomaly,
  scanReconciliations,
  listReconciliations,
  resolveReconciliation,
  finaliseAttendanceScope,
  listFinalisationLocks,
  reopenFinalisedLock,
};
