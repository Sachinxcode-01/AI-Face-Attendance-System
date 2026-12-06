'use strict';

const crypto = require('crypto');
const { eventBus, DOMAIN_EVENTS } = require('../../events/eventBus');
const cache = require('../../utils/cache');
const notificationService = require('../../services/notificationService');
const UserSession = require('../../models/UserSession');

let initialized = false;

/**
 * Publish a structured, tenant-scoped domain event onto the shared bus.
 * Only call AFTER the authoritative database transaction/write succeeds.
 */
function emitAdminDomainEvent(eventName, { collegeId, actorEmail, resourceType, resourceId, summary = {}, targetEmails = [] }) {
  return eventBus.publish(eventName, {
    eventId: crypto.randomUUID(),
    collegeId: collegeId || null,
    actorEmail: actorEmail || 'system',
    resourceType: resourceType || 'unknown',
    resourceId: resourceId ? String(resourceId) : null,
    summary,
    targetEmails: Array.isArray(targetEmails) ? targetEmails.map((e) => String(e).toLowerCase()) : [],
  });
}

/**
 * Register idempotent listeners that synchronize caches, sessions, and live notifications
 * across Student, Teacher, Parent, Admin, and Flutter clients.
 */
function initAdminInterconnectionListeners() {
  if (initialized) return;
  initialized = true;

  const invalidateUserScope = (emails = []) => {
    for (const email of emails) {
      if (!email) continue;
      cache.invalidateAnalyticsForUser(email);
    }
    cache.invalidate('t:');
  };

  eventBus.on(DOMAIN_EVENTS.TIMETABLE_UPDATED, (evt) => {
    const p = evt.payload || {};
    cache.invalidate('t:');
    invalidateUserScope(p.targetEmails);
    for (const email of p.targetEmails || []) {
      notificationService.sendPersonalMessage(email, {
        type: 'timetable_updated',
        eventId: p.eventId,
        collegeId: p.collegeId,
        timestamp: evt.timestamp,
      }).catch(() => { });
    }
  });

  eventBus.on(DOMAIN_EVENTS.GUARDIAN_REVOKED, async (evt) => {
    const p = evt.payload || {};
    invalidateUserScope(p.targetEmails);
    for (const email of p.targetEmails || []) {
      notificationService.sendPersonalMessage(email, {
        type: 'guardian_access_changed',
        eventId: p.eventId,
        action: p.summary?.action || 'updated',
        timestamp: evt.timestamp,
      }).catch(() => { });
    }
  });

  eventBus.on(DOMAIN_EVENTS.ATTENDANCE_CORRECTED, (evt) => {
    const p = evt.payload || {};
    invalidateUserScope(p.targetEmails);
    notificationService.broadcastLiveLogs({
      type: 'attendance_corrected',
      eventId: p.eventId,
      collegeId: p.collegeId,
      timestamp: evt.timestamp,
    }).catch(() => { });
  });

  eventBus.on(DOMAIN_EVENTS.SESSION_CLOSED, (evt) => {
    const p = evt.payload || {};
    cache.invalidate('t:');
    for (const email of p.targetEmails || []) {
      notificationService.sendPersonalMessage(email, {
        type: 'session_state_changed',
        session_id: p.resourceId,
        status: p.summary?.status || 'closed',
        timestamp: evt.timestamp,
      }).catch(() => { });
    }
  });

  eventBus.on(DOMAIN_EVENTS.DEVICE_STATUS_CHANGED, (evt) => {
    const p = evt.payload || {};
    notificationService.broadcastLiveLogs({
      type: 'device_status_changed',
      device_id: p.resourceId,
      status: p.summary?.status || 'updated',
      timestamp: evt.timestamp,
    }).catch(() => { });
  });

  eventBus.on('permission.changed', async (evt) => {
    const p = evt.payload || {};
    invalidateUserScope(p.targetEmails);
    if (p.summary?.revokeSessions && Array.isArray(p.targetEmails) && p.targetEmails.length > 0) {
      await UserSession.deleteMany({ userId: { $in: p.targetEmails } }).catch(() => { });
    }
    for (const email of p.targetEmails || []) {
      notificationService.sendPersonalMessage(email, {
        type: 'permission_changed',
        eventId: p.eventId,
        timestamp: evt.timestamp,
      }).catch(() => { });
    }
  });

  eventBus.on('student.transferred', (evt) => {
    const p = evt.payload || {};
    invalidateUserScope(p.targetEmails);
    for (const email of p.targetEmails || []) {
      notificationService.sendPersonalMessage(email, {
        type: 'academic_assignment_changed',
        eventId: p.eventId,
        summary: p.summary,
        timestamp: evt.timestamp,
      }).catch(() => { });
    }
  });

  eventBus.on('teacher.assignment_changed', (evt) => {
    const p = evt.payload || {};
    invalidateUserScope(p.targetEmails);
    for (const email of p.targetEmails || []) {
      notificationService.sendPersonalMessage(email, {
        type: 'faculty_assignment_changed',
        eventId: p.eventId,
        summary: p.summary,
        timestamp: evt.timestamp,
      }).catch(() => { });
    }
  });

  const userLifecycleEvents = [
    DOMAIN_EVENTS.USER_CREATED,
    DOMAIN_EVENTS.USER_UPDATED,
    DOMAIN_EVENTS.MEMBERSHIP_SUSPENDED,
    DOMAIN_EVENTS.MEMBERSHIP_REACTIVATED,
    DOMAIN_EVENTS.MEMBERSHIP_ARCHIVED,
    DOMAIN_EVENTS.MEMBERSHIP_RESTORED,
    DOMAIN_EVENTS.USER_ROLE_ASSIGNED,
    DOMAIN_EVENTS.USER_ROLE_REVOKED,
    DOMAIN_EVENTS.GUARDIAN_RELATIONSHIP_CHANGED,
  ];
  for (const eventName of userLifecycleEvents) {
    eventBus.on(eventName, (evt) => {
      const p = evt.payload || {};
      invalidateUserScope(p.targetEmails);
      for (const email of p.targetEmails || []) {
        notificationService.sendPersonalMessage(email, {
          type: eventName,
          eventId: p.eventId,
          collegeId: p.collegeId,
          resourceId: p.resourceId,
          timestamp: evt.timestamp,
        }).catch(() => { });
      }
    });
  }

  const academicStructureEvents = [
    DOMAIN_EVENTS.CAMPUS_UPDATED,
    DOMAIN_EVENTS.CAMPUS_ARCHIVED,
    DOMAIN_EVENTS.DEPARTMENT_CREATED,
    DOMAIN_EVENTS.DEPARTMENT_UPDATED,
    DOMAIN_EVENTS.DEPARTMENT_ARCHIVED,
    DOMAIN_EVENTS.PROGRAMME_UPDATED,
    DOMAIN_EVENTS.CURRICULUM_PUBLISHED,
    DOMAIN_EVENTS.SUBJECT_UPDATED,
    DOMAIN_EVENTS.SUBJECT_ARCHIVED,
    DOMAIN_EVENTS.SUBJECT_OFFERING_CREATED,
    DOMAIN_EVENTS.SUBJECT_OFFERING_CLOSED,
    DOMAIN_EVENTS.SECTION_UPDATED,
    DOMAIN_EVENTS.SECTION_ARCHIVED,
    DOMAIN_EVENTS.CLASSROOM_AVAILABILITY_CHANGED,
    DOMAIN_EVENTS.ACADEMIC_YEAR_ACTIVATED,
    DOMAIN_EVENTS.ACADEMIC_YEAR_CLOSED,
    DOMAIN_EVENTS.ACADEMIC_TERM_ACTIVATED,
    DOMAIN_EVENTS.ACADEMIC_TERM_CLOSED,
    DOMAIN_EVENTS.CALENDAR_PUBLISHED,
    DOMAIN_EVENTS.HOLIDAY_UPDATED,
  ];
  for (const eventName of academicStructureEvents) {
    eventBus.on(eventName, (evt) => {
      const p = evt.payload || {};
      cache.invalidate('t:');
      invalidateUserScope(p.targetEmails);
      notificationService.broadcastLiveLogs({
        type: eventName,
        eventId: p.eventId,
        collegeId: p.collegeId,
        resourceType: p.resourceType,
        resourceId: p.resourceId,
        timestamp: evt.timestamp,
      }).catch(() => { });
    });
  }
}

module.exports = {
  emitAdminDomainEvent,
  initAdminInterconnectionListeners,
  DOMAIN_EVENTS,
};
