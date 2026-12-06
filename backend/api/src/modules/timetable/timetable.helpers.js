'use strict';

const auditService = require('../../services/auditService');
const cache = require('../../utils/cache');
const { emitAdminDomainEvent } = require('../admin/interconnection.service');
const {
  parseTimeSlotRange,
  timeRangesOverlap,
  resolveCollegeContext,
  serializeDoc,
  csvCell,
} = require('../faculty/faculty.helpers');

// shortcut: in-process per-tenant lock serializes concurrent booking writes on a single Node instance; upgrade to Redis Redlock if scaled horizontally.
const tenantLocks = new Map();
async function withTenantScheduleLock(tenantKey, fn) {
  const key = String(tenantKey || 'global');
  const prev = tenantLocks.get(key) || Promise.resolve();
  let release;
  const gate = new Promise((r) => { release = r; });
  const tail = prev.then(() => gate).catch(() => gate);
  tenantLocks.set(key, tail);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (tenantLocks.get(key) === tail) tenantLocks.delete(key);
  }
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const JS_DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function normalizeDayName(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  return DAY_NAMES.find((d) => d.toLowerCase() === s || d.slice(0, 3).toLowerCase() === s.slice(0, 3)) || null;
}

function toDateKey(d) {
  if (!d) return null;
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())) return d.trim();
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10);
}

function getDayNameUtc(dateStrOrDate) {
  const dt = new Date(dateStrOrDate);
  if (Number.isNaN(dt.getTime())) return null;
  return JS_DOW_NAMES[dt.getUTCDay()];
}

function intervalsOverlap(aStart, aEnd, bStart, bEnd, bufferMinutes = 0) {
  if (aStart == null || aEnd == null || bStart == null || bEnd == null) return true;
  return aStart < (bEnd + bufferMinutes) && bStart < (aEnd + bufferMinutes);
}

function datesOverlap(startA, endA, startB, endB) {
  const sA = startA ? new Date(startA).getTime() : -8640000000000000;
  const eA = endA ? new Date(endA).getTime() : 8640000000000000;
  const sB = startB ? new Date(startB).getTime() : -8640000000000000;
  const eB = endB ? new Date(endB).getTime() : 8640000000000000;
  return sA <= eB && sB <= eA;
}

function parseRuleTime(startTime, endTime, fallbackTimeStr) {
  const combined = startTime && endTime ? `${startTime}-${endTime}` : (fallbackTimeStr || '09:00-10:00');
  const parsed = parseTimeSlotRange(combined);
  if (parsed.startMinutes !== null && parsed.endMinutes !== null && parsed.endMinutes > parsed.startMinutes) {
    return parsed;
  }
  return { startMinutes: 540, endMinutes: 600, durationMinutes: 60 };
}

function expandPatternDates({ pattern = 'weekly', days_of_week = [], start_date, end_date, holidayDates = new Set(), maxDays = 160 }) {
  const startKey = toDateKey(start_date) || toDateKey(new Date());
  const startDt = new Date(`${startKey}T00:00:00.000Z`);
  let endDt = end_date ? new Date(`${toDateKey(end_date)}T00:00:00.000Z`) : new Date(startDt.getTime() + 42 * 86400000);
  if (Number.isNaN(endDt.getTime()) || endDt < startDt) endDt = new Date(startDt.getTime() + 42 * 86400000);

  const normalizedDays = new Set((days_of_week || []).map(normalizeDayName).filter(Boolean));
  const out = [];
  const totalDays = Math.min(maxDays, Math.ceil((endDt - startDt) / 86400000) + 1);

  for (let i = 0; i < totalDays; i++) {
    const cur = new Date(startDt.getTime() + i * 86400000);
    const iso = cur.toISOString().slice(0, 10);
    const dayName = JS_DOW_NAMES[cur.getUTCDay()];
    const weekIdx = Math.floor(i / 7);

    let matches = false;
    if (pattern === 'single_date') {
      matches = i === 0;
    } else if (pattern === 'daily') {
      matches = dayName !== 'Sunday';
    } else if (pattern === 'alternate_weeks') {
      matches = weekIdx % 2 === 0 && (normalizedDays.size === 0 || normalizedDays.has(dayName));
    } else {
      matches = normalizedDays.size === 0 ? dayName !== 'Sunday' : normalizedDays.has(dayName);
    }

    if (matches) {
      out.push({
        date: iso,
        day: dayName,
        is_holiday: holidayDates.has(iso),
      });
    }
  }
  return out;
}

async function logTimetableAuditAndEvent({ action, domainEvent, actorEmail, actorRole, ip, collegeId, entityId, resourceType = 'timetable', details = {}, targetEmails = [] }) {
  await auditService.log(action, actorEmail || 'system', actorRole || 'admin', {
    ...details,
    college_id: collegeId ? String(collegeId) : undefined,
  }, ip, {
    module: 'TIMETABLE',
    entityId: entityId ? String(entityId) : undefined,
    collegeId: collegeId ? String(collegeId) : undefined,
  });

  if (domainEvent) {
    emitAdminDomainEvent(domainEvent, {
      collegeId: collegeId ? String(collegeId) : null,
      actorEmail,
      resourceType,
      resourceId: entityId ? String(entityId) : null,
      summary: { action, ...details },
      targetEmails,
    });
  }
  cache.invalidate('t:');
}

function buildIcsFromEntries(entries = [], calName = 'SmartFace Timetable') {
  const esc = (v) => String(v || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const fmt = (dt) => new Date(dt).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const now = new Date();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SmartFace Enterprise Scheduling//EN',
    `X-WR-CALNAME:${esc(calName)}`,
  ];

  for (const e of entries) {
    if (e.is_cancelled || e.status === 'cancelled' || e.status === 'holiday_skipped') continue;
    const dateKey = toDateKey(e.date) || toDateKey(now);
    const { startMinutes, endMinutes } = parseRuleTime(e.start_time, e.end_time, e.time);
    const dtStart = new Date(`${dateKey}T00:00:00.000Z`);
    dtStart.setUTCMinutes(startMinutes);
    const dtEnd = new Date(`${dateKey}T00:00:00.000Z`);
    dtEnd.setUTCMinutes(endMinutes);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id || e._id || Math.random().toString(36).slice(2)}@smartface.pro`,
      `DTSTAMP:${fmt(now)}`,
      `DTSTART:${fmt(dtStart)}`,
      `DTEND:${fmt(dtEnd)}`,
      `SUMMARY:${esc(e.subject)}${e.subject_code ? ` (${esc(e.subject_code)})` : ''}`,
      `LOCATION:${esc(e.room || 'Campus')}`,
      `DESCRIPTION:${esc(`Group: ${e.user_id || ''} | Faculty: ${e.substitute_faculty || e.teacher_email || 'Assigned'} | Type: ${e.session_type || 'lecture'}`)}`,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

module.exports = {
  DAY_NAMES,
  JS_DOW_NAMES,
  normalizeDayName,
  toDateKey,
  getDayNameUtc,
  parseTimeSlotRange,
  timeRangesOverlap,
  intervalsOverlap,
  datesOverlap,
  parseRuleTime,
  expandPatternDates,
  resolveCollegeContext,
  serializeDoc,
  csvCell,
  logTimetableAuditAndEvent,
  buildIcsFromEntries,
  withTenantScheduleLock,
};
