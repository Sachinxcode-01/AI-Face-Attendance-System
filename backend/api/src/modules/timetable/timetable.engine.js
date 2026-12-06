'use strict';

const mongoose = require('mongoose');
const TimetableVersion = require('../../models/TimetableVersion');
const RecurringScheduleRule = require('../../models/RecurringScheduleRule');
const ScheduledOccurrence = require('../../models/ScheduledOccurrence');
const ScheduleException = require('../../models/ScheduleException');
const Timetable = require('../../models/Timetable');
const Holiday = require('../../models/Holiday');
const AcademicTerm = require('../../models/AcademicTerm');
const Section = require('../../models/Section');
const Subject = require('../../models/Subject');
const SubjectOffering = require('../../models/SubjectOffering');
const Classroom = require('../../models/Classroom');
const User = require('../../models/User');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');
const {
  resolveCollegeContext,
  serializeDoc,
  normalizeDayName,
  toDateKey,
  parseRuleTime,
  expandPatternDates,
  logTimetableAuditAndEvent,
  withTenantScheduleLock,
} = require('./timetable.helpers');
const {
  validateProposedRule,
  evaluateVersionQuality,
  detectVersionConflicts,
} = require('./timetable.constraints');

async function resolveHierarchyMeta(ctx, body = {}) {
  const meta = {
    campus_id: body.campus_id && mongoose.Types.ObjectId.isValid(body.campus_id) ? body.campus_id : null,
    department_id: body.department_id && mongoose.Types.ObjectId.isValid(body.department_id) ? body.department_id : null,
    programme_id: body.programme_id && mongoose.Types.ObjectId.isValid(body.programme_id) ? body.programme_id : null,
    academic_year_id: body.academic_year_id && mongoose.Types.ObjectId.isValid(body.academic_year_id) ? body.academic_year_id : null,
    term_id: body.term_id && mongoose.Types.ObjectId.isValid(body.term_id) ? body.term_id : null,
    section_id: body.section_id && mongoose.Types.ObjectId.isValid(body.section_id) ? body.section_id : null,
  };
  const [secDoc, termDoc] = await Promise.all([
    meta.section_id ? Section.findById(meta.section_id).populate('course_id', 'code name').lean() : null,
    meta.term_id ? AcademicTerm.findById(meta.term_id).lean() : null,
  ]);
  return { meta, secDoc, termDoc };
}

async function listVersions(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  else filter.status = { $ne: 'archived' };
  if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) filter.department_id = query.department_id;
  if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
  if (query.term_id && mongoose.Types.ObjectId.isValid(query.term_id)) filter.term_id = query.term_id;
  if (query.section_id && mongoose.Types.ObjectId.isValid(query.section_id)) filter.section_id = query.section_id;

  const versions = await TimetableVersion.find(filter).sort({ created_at: -1 }).limit(100).lean();
  return { status: 200, body: { success: true, versions: versions.map(serializeDoc) } };
}

async function createVersion(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!body.name || !String(body.name).trim()) return { status: 400, body: { detail: 'Timetable name is required.' } };

  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: body.programme_id,
    academic_year_id: body.academic_year_id,
    term_id: body.term_id,
    section_id: body.section_id,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  const { meta, secDoc, termDoc } = await resolveHierarchyMeta(ctx, body);
  const existingCount = await TimetableVersion.countDocuments({
    college_id: ctx.collegeId,
    ...(meta.section_id ? { section_id: meta.section_id } : {}),
    ...(meta.term_id ? { term_id: meta.term_id } : {}),
  });

  const created = await TimetableVersion.create({
    college_id: ctx.collegeId,
    name: String(body.name).trim(),
    ...meta,
    academic_year: String(body.academic_year || termDoc?.academic_year || secDoc?.academic_year || '2026-2027').trim(),
    semester: String(body.semester || secDoc?.semester || termDoc?.term_number || '').trim(),
    version_number: existingCount + 1,
    parent_version_id: body.parent_version_id && mongoose.Types.ObjectId.isValid(body.parent_version_id) ? body.parent_version_id : null,
    effective_from: body.effective_from ? new Date(body.effective_from) : (termDoc?.start_date || new Date()),
    effective_to: body.effective_to ? new Date(body.effective_to) : (termDoc?.end_date || null),
    status: 'draft',
    change_summary: String(body.change_summary || 'Draft timetable created').slice(0, 300),
    created_by: actor.email,
  });

  await logTimetableAuditAndEvent({
    action: 'TIMETABLE_VERSION_CREATED',
    domainEvent: DOMAIN_EVENTS.TIMETABLE_CREATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: created._id.toString(),
    details: { name: created.name, version_number: created.version_number },
  });

  return { status: 201, body: { success: true, version: serializeDoc(created) } };
}

async function getVersionDetail(tenant, versionId) {
  if (!mongoose.Types.ObjectId.isValid(versionId)) return { status: 400, body: { detail: 'Invalid timetable version ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const ver = await TimetableVersion.findById(versionId).lean();
  if (!ver) return { status: 404, body: { detail: 'Timetable version not found.' } };
  if (!tenant.isSuperAdmin && ver.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  const [rules, occurrences, quality] = await Promise.all([
    RecurringScheduleRule.find({ college_id: ctx.collegeId, timetable_version_id: versionId, status: { $ne: 'archived' } }).sort({ start_time: 1 }).lean(),
    ScheduledOccurrence.find({ college_id: ctx.collegeId, timetable_version_id: versionId }).sort({ date: 1, start_time: 1 }).limit(300).lean(),
    evaluateVersionQuality(tenant, versionId),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      version: serializeDoc(ver),
      rules: rules.map(serializeDoc),
      occurrences: occurrences.map(serializeDoc),
      quality,
    },
  };
}

async function buildResolvedRulePayload(ctx, ver, body) {
  let offDoc = null;
  if (body.subject_offering_id && mongoose.Types.ObjectId.isValid(body.subject_offering_id)) {
    offDoc = await SubjectOffering.findOne({ _id: body.subject_offering_id, college_id: ctx.collegeId }).populate('subject_id', 'name code').lean();
  }
  const subDoc = body.subject_id && mongoose.Types.ObjectId.isValid(body.subject_id)
    ? await Subject.findOne({ _id: body.subject_id, college_id: ctx.collegeId }, 'name code').lean()
    : offDoc?.subject_id || null;
  const secDoc = (body.section_id && mongoose.Types.ObjectId.isValid(body.section_id)) || ver.section_id
    ? await Section.findById(body.section_id || ver.section_id).lean()
    : null;
  const roomDoc = body.classroom_id && mongoose.Types.ObjectId.isValid(body.classroom_id)
    ? await Classroom.findOne({ _id: body.classroom_id, college_id: ctx.collegeId }).lean()
    : (body.room ? await Classroom.findOne({ college_id: ctx.collegeId, room_number: String(body.room).trim().toUpperCase() }).lean() : null);

  const teacherEmail = String(body.teacher_email || offDoc?.teacher_email || '').trim().toLowerCase();
  const facDoc = teacherEmail ? await User.findOne({ email: teacherEmail }, '_id full_name').lean() : null;

  const days = Array.isArray(body.days_of_week) && body.days_of_week.length
    ? body.days_of_week.map(normalizeDayName).filter(Boolean)
    : [normalizeDayName(body.day) || 'Monday'];
  const { startMinutes, endMinutes, durationMinutes } = parseRuleTime(body.start_time, body.end_time, body.time);
  const startTime = body.start_time || `${String(Math.floor(startMinutes / 60)).padStart(2, '0')}:${String(startMinutes % 60).padStart(2, '0')}`;
  const endTime = body.end_time || `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;

  return {
    college_id: ctx.collegeId,
    timetable_version_id: ver._id,
    campus_id: body.campus_id || ver.campus_id || null,
    department_id: body.department_id || ver.department_id || null,
    programme_id: body.programme_id || ver.programme_id || offDoc?.programme_id || null,
    term_id: body.term_id || ver.term_id || offDoc?.term_id || null,
    section_id: body.section_id || ver.section_id || offDoc?.section_id || null,
    subject_id: subDoc?._id || body.subject_id || null,
    subject_offering_id: offDoc?._id || null,
    slot_id: body.slot_id && mongoose.Types.ObjectId.isValid(body.slot_id) ? body.slot_id : null,
    classroom_id: roomDoc?._id || null,
    faculty_user_id: facDoc?._id || null,
    user_id: String(body.user_id || (secDoc ? `${secDoc.name}_SEM${secDoc.semester}` : '') || 'GENERAL').trim().toUpperCase(),
    batch_group: String(body.batch_group || '').trim(),
    subject: String(body.subject || subDoc?.name || '').trim(),
    subject_code: String(body.subject_code || subDoc?.code || '').trim().toUpperCase(),
    teacher_email: teacherEmail,
    co_faculty_emails: Array.isArray(body.co_faculty_emails) ? body.co_faculty_emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean) : [],
    faculty_name: facDoc?.full_name || String(body.faculty_name || '').trim(),
    room: roomDoc?.room_number || String(body.room || '').trim().toUpperCase(),
    session_type: ['lecture', 'lab', 'practical', 'tutorial', 'special', 'exam'].includes(body.session_type) ? body.session_type : 'lecture',
    academic_year: String(body.academic_year || ver.academic_year || '').trim(),
    semester: String(body.semester || ver.semester || '').trim(),
    pattern: ['daily', 'weekly', 'alternate_weeks', 'custom_weekdays', 'single_date'].includes(body.pattern) ? body.pattern : 'weekly',
    days_of_week: days,
    start_time: startTime,
    end_time: endTime,
    duration_minutes: durationMinutes,
    effective_start_date: body.effective_start_date ? new Date(body.effective_start_date) : (ver.effective_from || new Date()),
    effective_end_date: body.effective_end_date ? new Date(body.effective_end_date) : (ver.effective_to || null),
    locked: Boolean(body.locked),
    is_makeup: Boolean(body.is_makeup),
  };
}

async function createRule(tenant, versionId, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(versionId)) return { status: 400, body: { detail: 'Invalid timetable version ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  return withTenantScheduleLock(ctx.collegeIdStr, async () => {
    const ver = await TimetableVersion.findById(versionId);
    if (!ver) return { status: 404, body: { detail: 'Timetable version not found.' } };
    if (!tenant.isSuperAdmin && ver.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };
    if (['superseded', 'archived'].includes(ver.status)) {
      return { status: 409, body: { detail: `Cannot add lectures directly to a "${ver.status}" timetable.` } };
    }
    if (ver.status === 'published' && !body.confirm_published_amendment) {
      return { status: 409, body: { detail: 'Published timetables require explicit amendment confirmation or editing a draft/replacement version.' } };
    }

    const payload = await buildResolvedRulePayload(ctx, ver, body);
    if (!payload.subject) return { status: 400, body: { detail: 'subject or subject_offering_id is required.' } };

    const check = await validateProposedRule(tenant, payload, { versionId });
    if (!check.ok && !body.save_with_warnings) {
      return { status: 409, body: { detail: check.conflicts[0]?.detail || 'Scheduling conflict detected.', conflicts: check.conflicts } };
    }

    const rule = await RecurringScheduleRule.create({
      ...payload,
      status: ver.status === 'published' ? 'active' : 'draft',
      created_by: actor.email,
    });

    if (ver.status === 'validated') {
      ver.status = 'draft';
      await ver.save();
    }

    await logTimetableAuditAndEvent({
      action: 'LECTURE_RULE_CREATED',
      domainEvent: DOMAIN_EVENTS.LECTURE_CREATED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: rule._id.toString(),
      resourceType: 'schedule_rule',
      details: { version_id: versionId, subject: rule.subject, days: rule.days_of_week, time: `${rule.start_time}-${rule.end_time}` },
      targetEmails: rule.teacher_email ? [rule.teacher_email] : [],
    });

    return { status: 201, body: { success: true, rule: serializeDoc(rule), conflicts: check.conflicts } };
  });
}

async function moveOrUpdateRule(tenant, ruleId, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(ruleId)) return { status: 400, body: { detail: 'Invalid rule ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const rule = await RecurringScheduleRule.findById(ruleId);
  if (!rule) return { status: 404, body: { detail: 'Schedule rule not found.' } };
  if (!tenant.isSuperAdmin && rule.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  const ver = await TimetableVersion.findById(rule.timetable_version_id);
  if (!ver || ['superseded', 'archived'].includes(ver.status)) {
    return { status: 409, body: { detail: 'Cannot mutate rules belonging to superseded or archived timetables.' } };
  }
  if (rule.locked && body.locked !== false) {
    return { status: 409, body: { detail: 'Lecture is locked. Unlock before moving or editing.' } };
  }
  if (ver.status === 'published' && !body.confirm_published_amendment) {
    return { status: 409, body: { detail: 'Published schedules require amendment workflow or draft editing.' } };
  }
  if (body.expected_version !== undefined && Number(body.expected_version) !== (rule.version || 1)) {
    return { status: 409, body: { detail: 'Concurrent modification detected: rule was updated by another administrator. Refresh and retry.' } };
  }

  const candidate = { ...rule.toObject() };
  if (body.day !== undefined) candidate.days_of_week = [normalizeDayName(body.day)].filter(Boolean);
  if (Array.isArray(body.days_of_week)) candidate.days_of_week = body.days_of_week.map(normalizeDayName).filter(Boolean);
  if (body.start_time !== undefined) candidate.start_time = String(body.start_time).trim();
  if (body.end_time !== undefined) candidate.end_time = String(body.end_time).trim();
  if (body.room !== undefined) candidate.room = String(body.room).trim().toUpperCase();
  if (body.teacher_email !== undefined) candidate.teacher_email = String(body.teacher_email).trim().toLowerCase();
  if (body.subject !== undefined) candidate.subject = String(body.subject).trim();
  if (body.session_type !== undefined) candidate.session_type = body.session_type;
  if (body.batch_group !== undefined) candidate.batch_group = String(body.batch_group).trim();
  if (typeof body.locked === 'boolean') candidate.locked = body.locked;

  const parsed = parseRuleTime(candidate.start_time, candidate.end_time);
  candidate.duration_minutes = parsed.durationMinutes;

  const check = await validateProposedRule(tenant, candidate, { versionId: ver._id.toString(), excludeRuleId: ruleId });
  if (!check.ok && !body.save_with_warnings) {
    return {
      status: 409,
      body: {
        revert: true,
        detail: check.conflicts[0]?.detail || 'Proposed move causes scheduling conflict.',
        conflicts: check.conflicts,
      },
    };
  }

  const prevSnapshot = {
    days_of_week: rule.days_of_week,
    start_time: rule.start_time,
    end_time: rule.end_time,
    room: rule.room,
    teacher_email: rule.teacher_email,
  };

  Object.assign(rule, {
    days_of_week: candidate.days_of_week,
    start_time: candidate.start_time,
    end_time: candidate.end_time,
    duration_minutes: candidate.duration_minutes,
    room: candidate.room,
    teacher_email: candidate.teacher_email,
    subject: candidate.subject,
    session_type: candidate.session_type,
    batch_group: candidate.batch_group,
    locked: candidate.locked,
    version: (rule.version || 1) + 1,
  });
  await rule.save();

  await logTimetableAuditAndEvent({
    action: 'LECTURE_RULE_UPDATED',
    domainEvent: DOMAIN_EVENTS.TIMETABLE_DRAFT_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: ruleId,
    resourceType: 'schedule_rule',
    details: { previous: prevSnapshot, updated: { days_of_week: rule.days_of_week, start_time: rule.start_time, end_time: rule.end_time, room: rule.room } },
    targetEmails: rule.teacher_email ? [rule.teacher_email] : [],
  });

  return { status: 200, body: { success: true, rule: serializeDoc(rule), conflicts: check.conflicts } };
}

async function deleteOrDuplicateRule(tenant, ruleId, mode, actor) {
  if (!mongoose.Types.ObjectId.isValid(ruleId)) return { status: 400, body: { detail: 'Invalid rule ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const rule = await RecurringScheduleRule.findById(ruleId);
  if (!rule) return { status: 404, body: { detail: 'Rule not found.' } };
  if (!tenant.isSuperAdmin && rule.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  const ver = await TimetableVersion.findById(rule.timetable_version_id).lean();
  if (mode === 'delete') {
    if (ver && !['draft', 'validated'].includes(ver.status)) {
      return { status: 409, body: { detail: 'Only rules inside draft/validated versions can be deleted.' } };
    }
    const conductedCount = await ScheduledOccurrence.countDocuments({ rule_id: ruleId, status: 'completed' });
    if (conductedCount > 0) return { status: 409, body: { detail: 'Cannot delete rule with completed occurrences.' } };
    await ScheduledOccurrence.deleteMany({ rule_id: ruleId, status: { $in: ['draft', 'scheduled'] } });
    await RecurringScheduleRule.deleteOne({ _id: ruleId });
    return { status: 200, body: { success: true } };
  }

  // Duplicate
  const nextDays = rule.days_of_week[0] === 'Monday' ? ['Tuesday'] : ['Friday'];
  const copy = await RecurringScheduleRule.create({
    ...rule.toObject(),
    _id: undefined,
    days_of_week: nextDays,
    locked: false,
    status: ver?.status === 'published' ? 'draft' : rule.status,
    created_by: actor.email,
    version: 1,
  });
  return { status: 201, body: { success: true, rule: serializeDoc(copy) } };
}

async function previewRuleOccurrences(tenant, ruleId) {
  if (!mongoose.Types.ObjectId.isValid(ruleId)) return { status: 400, body: { detail: 'Invalid rule ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const rule = await RecurringScheduleRule.findById(ruleId).lean();
  if (!rule) return { status: 404, body: { detail: 'Rule not found.' } };
  if (!tenant.isSuperAdmin && rule.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  const holidays = await Holiday.find({ $or: [{ college_id: ctx.collegeIdStr }, { college_id: null }], status: { $ne: 'archived' } }).lean();
  const hSet = new Set(holidays.map((h) => toDateKey(h.date)).filter(Boolean));
  const occs = expandPatternDates({
    pattern: rule.pattern,
    days_of_week: rule.days_of_week,
    start_date: rule.effective_start_date,
    end_date: rule.effective_end_date,
    holidayDates: hSet,
    maxDays: 90,
  });
  return { status: 200, body: { success: true, rule_id: ruleId, occurrences: occs } };
}

/**
 * Validate -> Submit -> Approve -> Publish atomic pipeline.
 */
async function transitionVersion(tenant, versionId, action, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(versionId)) return { status: 400, body: { detail: 'Invalid version ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const ver = await TimetableVersion.findById(versionId);
  if (!ver) return { status: 404, body: { detail: 'Timetable version not found.' } };
  if (!tenant.isSuperAdmin && ver.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  if (action === 'validate') {
    const conflictRes = await detectVersionConflicts(tenant, versionId);
    const quality = await evaluateVersionQuality(tenant, versionId);
    ver.quality_summary = quality;
    ver.validation_summary = { hard_violations: conflictRes.body.hard_violations, issues: conflictRes.body.conflicts.slice(0, 30) };
    if (conflictRes.body.hard_violations === 0 && quality.scheduled_rules > 0) ver.status = 'validated';
    await ver.save();
    await logTimetableAuditAndEvent({
      action: 'TIMETABLE_VALIDATED',
      domainEvent: DOMAIN_EVENTS.TIMETABLE_VALIDATED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: versionId,
      details: { hard_violations: conflictRes.body.hard_violations, eligible: quality.publication_eligible },
    });
    return { status: 200, body: { success: true, version: serializeDoc(ver), validation: ver.validation_summary, quality } };
  }

  if (action === 'submit') {
    ver.status = 'pending_approval';
    ver.submitted_by = actor.email;
    ver.submitted_at = new Date();
    await ver.save();
    return { status: 200, body: { success: true, version: serializeDoc(ver) } };
  }

  if (action === 'approve') {
    const conflictRes = await detectVersionConflicts(tenant, versionId);
    if (conflictRes.body.hard_violations > 0) {
      return { status: 409, body: { detail: `Cannot approve timetable with ${conflictRes.body.hard_violations} unresolved hard conflict(s).`, conflicts: conflictRes.body.conflicts } };
    }
    ver.status = 'approved';
    ver.approved_by = actor.email;
    ver.approved_at = new Date();
    await ver.save();
    return { status: 200, body: { success: true, version: serializeDoc(ver) } };
  }

  if (action === 'publish') {
    if (['superseded', 'archived'].includes(ver.status)) {
      return { status: 409, body: { detail: `Cannot publish a "${ver.status}" timetable.` } };
    }
    const rules = await RecurringScheduleRule.find({ college_id: ctx.collegeId, timetable_version_id: versionId, status: { $in: ['draft', 'active'] } });
    if (rules.length === 0) return { status: 409, body: { detail: 'Cannot publish an empty timetable draft.' } };

    const conflictRes = await detectVersionConflicts(tenant, versionId);
    if (conflictRes.body.hard_violations > 0) {
      return {
        status: 409,
        body: { detail: `Publication blocked: ${conflictRes.body.hard_violations} unresolved hard scheduling conflict(s).`, conflicts: conflictRes.body.conflicts },
      };
    }

    // Supersede any existing published version for the same scope
    const scopeFilter = {
      college_id: ctx.collegeId,
      _id: { $ne: ver._id },
      status: 'published',
      ...(ver.section_id ? { section_id: ver.section_id } : { section_id: null }),
      ...(ver.term_id ? { term_id: ver.term_id } : { term_id: null }),
    };
    const oldPublished = await TimetableVersion.find(scopeFilter, '_id').lean();
    if (oldPublished.length > 0) {
      const oldIds = oldPublished.map((v) => v._id);
      await TimetableVersion.updateMany({ _id: { $in: oldIds } }, { $set: { status: 'superseded' } });
      await Timetable.updateMany(
        { college_id: ctx.collegeIdStr, timetable_version_id: { $in: oldIds.map((x) => x.toString()) }, status: 'published' },
        { $set: { status: 'superseded' } }
      );
      await ScheduledOccurrence.updateMany(
        {
          college_id: ctx.collegeId,
          timetable_version_id: { $in: oldIds },
          date: { $gte: toDateKey(new Date()) },
          status: { $in: ['published', 'scheduled'] },
        },
        { $set: { status: 'archived' } }
      );
    }

    const quality = await evaluateVersionQuality(tenant, versionId);
    ver.status = 'published';
    ver.published_by = actor.email;
    ver.published_at = new Date();
    ver.effective_from = body.effective_from ? new Date(body.effective_from) : (ver.effective_from || new Date());
    ver.quality_summary = quality;
    await ver.save();

    await RecurringScheduleRule.updateMany({ _id: { $in: rules.map((r) => r._id) } }, { $set: { status: 'active' } });

    // Materialize ScheduledOccurrence instances respecting holidays & synchronize legacy Timetable rows
    const holidays = await Holiday.find({ $or: [{ college_id: ctx.collegeIdStr }, { college_id: null }], status: { $ne: 'archived' } }).lean();
    const holidaySet = new Set(holidays.map((h) => toDateKey(h.date)).filter(Boolean));
    const notifyEmails = new Set();

    const occOps = [];
    for (const r of rules) {
      if (r.teacher_email) notifyEmails.add(r.teacher_email);
      const dates = expandPatternDates({
        pattern: r.pattern,
        days_of_week: r.days_of_week,
        start_date: r.effective_start_date || ver.effective_from || new Date(),
        end_date: r.effective_end_date || ver.effective_to || null,
        holidayDates: holidaySet,
        maxDays: 60,
      });

      for (const dt of dates) {
        const occKey = `${ver._id}_${r._id}_${dt.date}_${r.start_time}`;
        occOps.push({
          updateOne: {
            filter: { college_id: ctx.collegeId, occurrence_key: occKey },
            update: {
              $setOnInsert: {
                college_id: ctx.collegeId,
                timetable_version_id: ver._id,
                rule_id: r._id,
                occurrence_key: occKey,
                campus_id: r.campus_id,
                department_id: r.department_id,
                programme_id: r.programme_id,
                term_id: r.term_id,
                section_id: r.section_id,
                subject_id: r.subject_id,
                subject_offering_id: r.subject_offering_id,
                classroom_id: r.classroom_id,
                faculty_user_id: r.faculty_user_id,
                user_id: r.user_id,
                batch_group: r.batch_group,
                subject: r.subject,
                subject_code: r.subject_code,
                teacher_email: r.teacher_email,
                co_faculty_emails: r.co_faculty_emails || [],
                room: r.room,
                session_type: r.session_type,
                date: dt.date,
                day: dt.day,
                start_time: r.start_time,
                end_time: r.end_time,
                time: `${r.start_time}-${r.end_time}`,
                duration_minutes: r.duration_minutes,
                locked: r.locked,
                is_makeup: r.is_makeup,
                original_cancelled_occurrence_id: r.original_occurrence_id,
                status: dt.is_holiday ? 'holiday_skipped' : 'published',
              },
            },
            upsert: true,
          },
        });
      }

      // Sync weekly rows into legacy Timetable collection for Student/Teacher/Parent/Flutter portals
      for (const day of r.days_of_week || []) {
        await Timetable.findOneAndUpdate(
          {
            college_id: ctx.collegeIdStr,
            user_id: r.user_id,
            day,
            time: `${r.start_time}-${r.end_time}`,
            academic_year: r.academic_year || ver.academic_year || '',
          },
          {
            $set: {
              subject: r.subject,
              subject_code: r.subject_code,
              room: r.room,
              teacher_email: r.teacher_email,
              faculty_name: r.faculty_name,
              session_type: r.session_type,
              semester: r.semester || ver.semester || '',
              section_id: r.section_id ? r.section_id.toString() : '',
              subject_id: r.subject_id ? r.subject_id.toString() : '',
              subject_offering_id: r.subject_offering_id ? r.subject_offering_id.toString() : '',
              timetable_version_id: ver._id.toString(),
              rule_id: r._id.toString(),
              classroom_id: r.classroom_id ? r.classroom_id.toString() : '',
              department_id: r.department_id ? r.department_id.toString() : '',
              programme_id: r.programme_id ? r.programme_id.toString() : '',
              term_id: r.term_id ? r.term_id.toString() : '',
              campus_id: r.campus_id ? r.campus_id.toString() : '',
              batch_group: r.batch_group || '',
              start_time: r.start_time,
              end_time: r.end_time,
              duration_minutes: r.duration_minutes,
              locked: r.locked,
              is_cancelled: false,
              status: 'published',
              published_at: ver.published_at,
              published_by: actor.email,
            },
          },
          { upsert: true }
        ).catch(() => {});
      }
    }

    if (occOps.length > 0) {
      await ScheduledOccurrence.bulkWrite(occOps, { ordered: false }).catch(() => {});
    }

    await logTimetableAuditAndEvent({
      action: 'TIMETABLE_PUBLISHED',
      domainEvent: DOMAIN_EVENTS.TIMETABLE_PUBLISHED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: versionId,
      details: { name: ver.name, version_number: ver.version_number, rules_count: rules.length, occurrences_generated: occOps.length },
      targetEmails: [...notifyEmails],
    });

    return {
      status: 200,
      body: {
        success: true,
        version: serializeDoc(ver),
        published_rules: rules.length,
        occurrences_generated: occOps.length,
        quality,
      },
    };
  }

  if (action === 'archive') {
    if (ver.status === 'published') return { status: 409, body: { detail: 'Supersede or publish a replacement before archiving the live timetable.' } };
    ver.status = 'archived';
    ver.archived_by = actor.email;
    ver.archived_at = new Date();
    await ver.save();
    await logTimetableAuditAndEvent({
      action: 'TIMETABLE_ARCHIVED',
      domainEvent: DOMAIN_EVENTS.TIMETABLE_ARCHIVED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: versionId,
    });
    return { status: 200, body: { success: true, version: serializeDoc(ver) } };
  }

  if (action === 'duplicate') {
    const newVerRes = await createVersion(tenant, {
      ...ver.toObject(),
      name: `${ver.name} (Draft Copy)`,
      parent_version_id: ver._id,
      change_summary: `Duplicated from v${ver.version_number}`,
    }, actor);
    if (newVerRes.status >= 300) return newVerRes;

    const srcRules = await RecurringScheduleRule.find({ college_id: ctx.collegeId, timetable_version_id: ver._id, status: { $ne: 'archived' } }).lean();
    if (srcRules.length > 0) {
      await RecurringScheduleRule.insertMany(srcRules.map((r) => ({
        ...r,
        _id: undefined,
        timetable_version_id: newVerRes.body.version.id,
        status: 'draft',
        created_by: actor.email,
        created_at: new Date(),
        updated_at: new Date(),
      })));
    }
    return { status: 201, body: { success: true, version: newVerRes.body.version, copied_rules: srcRules.length } };
  }

  return { status: 400, body: { detail: `Unsupported timetable version action "${action}".` } };
}

async function deleteDraftVersion(tenant, versionId) {
  if (!mongoose.Types.ObjectId.isValid(versionId)) return { status: 400, body: { detail: 'Invalid version ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const ver = await TimetableVersion.findById(versionId).lean();
  if (!ver) return { status: 404, body: { detail: 'Version not found.' } };
  if (!tenant.isSuperAdmin && ver.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };
  if (!['draft', 'validated'].includes(ver.status)) return { status: 409, body: { detail: 'Only draft/validated versions can be deleted. Archive instead.' } };
  await ScheduledOccurrence.deleteMany({ timetable_version_id: versionId });
  await RecurringScheduleRule.deleteMany({ timetable_version_id: versionId });
  await TimetableVersion.deleteOne({ _id: versionId });
  return { status: 200, body: { success: true } };
}

async function compareVersions(tenant, baseId, targetId) {
  if (!mongoose.Types.ObjectId.isValid(baseId) || !mongoose.Types.ObjectId.isValid(targetId)) {
    return { status: 400, body: { detail: 'Valid source and comparison version IDs are required.' } };
  }
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const [vA, vB] = await Promise.all([
    TimetableVersion.findOne({ _id: baseId, college_id: ctx.collegeId }).lean(),
    TimetableVersion.findOne({ _id: targetId, college_id: ctx.collegeId }).lean(),
  ]);
  if (!vA || !vB) return { status: 404, body: { detail: 'One or both timetable versions not found.' } };

  const [rA, rB] = await Promise.all([
    RecurringScheduleRule.find({ timetable_version_id: baseId, status: { $ne: 'archived' } }).lean(),
    RecurringScheduleRule.find({ timetable_version_id: targetId, status: { $ne: 'archived' } }).lean(),
  ]);

  const sig = (r) => `${r.user_id}|${r.subject}|${(r.days_of_week || []).join(',')}|${r.start_time}-${r.end_time}`;
  const mapA = new Map(rA.map((r) => [sig(r), r]));
  const mapB = new Map(rB.map((r) => [sig(r), r]));

  const added = [];
  const removed = [];
  const modified = [];
  for (const [k, rb] of mapB.entries()) {
    const ra = mapA.get(k);
    if (!ra) added.push(serializeDoc(rb));
    else if (ra.room !== rb.room || ra.teacher_email !== rb.teacher_email || ra.duration_minutes !== rb.duration_minutes) {
      modified.push({
        subject: rb.subject,
        user_id: rb.user_id,
        days: rb.days_of_week,
        time: `${rb.start_time}-${rb.end_time}`,
        from: { room: ra.room, teacher_email: ra.teacher_email, duration_minutes: ra.duration_minutes },
        to: { room: rb.room, teacher_email: rb.teacher_email, duration_minutes: rb.duration_minutes },
      });
    }
  }
  for (const [k, ra] of mapA.entries()) {
    if (!mapB.has(k)) removed.push(serializeDoc(ra));
  }

  return {
    status: 200,
    body: {
      success: true,
      base_version: { id: vA._id.toString(), name: vA.name, version_number: vA.version_number },
      target_version: { id: vB._id.toString(), name: vB.name, version_number: vB.version_number },
      diff: { added, removed, modified },
    },
  };
}

module.exports = {
  listVersions,
  createVersion,
  getVersionDetail,
  createRule,
  moveOrUpdateRule,
  deleteOrDuplicateRule,
  previewRuleOccurrences,
  transitionVersion,
  deleteDraftVersion,
  compareVersions,
};
