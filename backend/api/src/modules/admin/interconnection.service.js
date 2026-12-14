'use strict';

const crypto = require('crypto');
const { eventBus, DOMAIN_EVENTS } = require('../../events/eventBus');
const cache = require('../../utils/cache');
const notificationService = require('../../services/notificationService');
const UserSession = require('../../models/UserSession');
const User = require('../../models/User');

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
  }, p.collegeId || null).catch(() => { });
});

eventBus.on(DOMAIN_EVENTS.SESSION_CLOSED, (evt) => {
  const p = evt.payload || {};
  cache.invalidate('t:');
  if (p.summary?.status === 'cancelled') {
    invalidateUserScope(p.targetEmails);
  }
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
    collegeId: p.collegeId,
    status: p.summary?.status || 'updated',
    timestamp: evt.timestamp,
}, p.collegeId || null).catch(() => { });
  });

eventBus.on('permission.changed', async (evt) => {
  const p = evt.payload || {};
  invalidateUserScope(p.targetEmails);
  if (p.summary?.revokeSessions && Array.isArray(p.targetEmails) && p.targetEmails.length > 0) {
    const normalizedEmails = p.targetEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
    const changedAt = new Date();
    await User.updateMany(
      { email: { $in: normalizedEmails } },
      { $set: { permissions_changed_at: changedAt } }
    ).catch(() => { });
    const attemptDelete = async (attempt = 1) => {
      try {
        if (process.env.NODE_ENV === 'test') {
          const sessions = await UserSession.find({ userId: { $in: normalizedEmails } }, 'tokenHash').lean();
          if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
          for (const s of sessions) {
            if (s.tokenHash) global._revokedTestTokens.add(s.tokenHash);
          }
        }
        await UserSession.deleteMany({ userId: { $in: normalizedEmails } });
      } catch {
        if (attempt < 3) {
          const timer = setTimeout(() => { attemptDelete(attempt + 1); }, attempt * 1000);
          if (timer.unref) timer.unref();
        }
      }
    };
    await attemptDelete(1);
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

const enrolmentLifecycleEvents = [
  DOMAIN_EVENTS.STUDENT_ADMITTED,
  DOMAIN_EVENTS.STUDENT_ADMISSION_UPDATED,
  DOMAIN_EVENTS.ENROLMENT_CREATED,
  DOMAIN_EVENTS.ENROLMENT_ACTIVATED,
  DOMAIN_EVENTS.ENROLMENT_UPDATED,
  DOMAIN_EVENTS.ENROLMENT_COMPLETED,
  DOMAIN_EVENTS.ENROLMENT_WITHDRAWN,
  DOMAIN_EVENTS.STUDENT_SECTION_ASSIGNED,
  DOMAIN_EVENTS.STUDENT_SECTION_TRANSFERRED,
  DOMAIN_EVENTS.STUDENT_PROGRAMME_TRANSFERRED,
  DOMAIN_EVENTS.STUDENT_CAMPUS_TRANSFERRED,
  DOMAIN_EVENTS.SUBJECT_REGISTRATION_CREATED,
  DOMAIN_EVENTS.SUBJECT_REGISTRATION_ENDED,
  DOMAIN_EVENTS.STUDENT_PROGRESSION_APPROVED,
  DOMAIN_EVENTS.STUDENT_PROMOTED,
  DOMAIN_EVENTS.STUDENT_REPEAT_ENROLMENT_CREATED,
  DOMAIN_EVENTS.STUDENT_ACADEMIC_HOLD_CREATED,
  DOMAIN_EVENTS.STUDENT_ACADEMIC_HOLD_RESOLVED,
  DOMAIN_EVENTS.STUDENT_READMITTED,
  DOMAIN_EVENTS.STUDENT_PROGRAMME_COMPLETED,
  DOMAIN_EVENTS.STUDENT_GRADUATION_RECORDED,
];
for (const eventName of enrolmentLifecycleEvents) {
  eventBus.on(eventName, (evt) => {
    const p = evt.payload || {};
    cache.invalidate('t:');
    invalidateUserScope(p.targetEmails);
    for (const email of p.targetEmails || []) {
      notificationService.sendPersonalMessage(email, {
        type: eventName,
        eventId: p.eventId,
        collegeId: p.collegeId,
        resourceType: p.resourceType,
        resourceId: p.resourceId,
        summary: p.summary,
        timestamp: evt.timestamp,
      }).catch(() => { });
    }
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

  const facultyLifecycleEvents = [
    DOMAIN_EVENTS.FACULTY_DEPARTMENT_ASSIGNED,
    DOMAIN_EVENTS.FACULTY_DEPARTMENT_TRANSFERRED,
    DOMAIN_EVENTS.FACULTY_SUBJECT_ELIGIBILITY_UPDATED,
    DOMAIN_EVENTS.FACULTY_ASSIGNMENT_CREATED,
    DOMAIN_EVENTS.FACULTY_ASSIGNMENT_UPDATED,
    DOMAIN_EVENTS.FACULTY_ASSIGNMENT_ACTIVATED,
    DOMAIN_EVENTS.FACULTY_ASSIGNMENT_REVOKED,
    DOMAIN_EVENTS.FACULTY_ASSIGNMENT_COMPLETED,
    DOMAIN_EVENTS.FACULTY_ASSIGNMENT_ARCHIVED,
    DOMAIN_EVENTS.FACULTY_COORDINATOR_ASSIGNED,
    DOMAIN_EVENTS.FACULTY_HOD_ASSIGNED,
    DOMAIN_EVENTS.FACULTY_AVAILABILITY_UPDATED,
    DOMAIN_EVENTS.FACULTY_WORKLOAD_POLICY_UPDATED,
    DOMAIN_EVENTS.FACULTY_SUBSTITUTE_ASSIGNED,
    DOMAIN_EVENTS.FACULTY_SUBSTITUTE_CANCELLED,
    DOMAIN_EVENTS.FACULTY_SUBSTITUTE_COMPLETED,
    DOMAIN_EVENTS.FACULTY_TEMPORARY_ACTIVATED,
    DOMAIN_EVENTS.FACULTY_REPLACEMENT_COMPLETED,
  ];
  for (const eventName of facultyLifecycleEvents) {
    eventBus.on(eventName, (evt) => {
      const p = evt.payload || {};
      cache.invalidate('t:');
      invalidateUserScope(p.targetEmails);
      for (const email of p.targetEmails || []) {
        notificationService.sendPersonalMessage(email, {
          type: eventName,
          eventId: p.eventId,
          collegeId: p.collegeId,
          resourceType: p.resourceType,
          resourceId: p.resourceId,
          summary: p.summary,
          timestamp: evt.timestamp,
        }).catch(() => { });
      }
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

  const timetableLifecycleEvents = [
    DOMAIN_EVENTS.TIMETABLE_CREATED,
    DOMAIN_EVENTS.TIMETABLE_DRAFT_UPDATED,
    DOMAIN_EVENTS.TIMETABLE_GENERATION_COMPLETED,
    DOMAIN_EVENTS.TIMETABLE_VALIDATED,
    DOMAIN_EVENTS.TIMETABLE_PUBLISHED,
    DOMAIN_EVENTS.TIMETABLE_VERSION_SUPERSEDED,
    DOMAIN_EVENTS.LECTURE_CREATED,
    DOMAIN_EVENTS.LECTURE_RESCHEDULED,
    DOMAIN_EVENTS.LECTURE_CANCELLED,
    DOMAIN_EVENTS.LECTURE_RESTORED,
    DOMAIN_EVENTS.LECTURE_CLASSROOM_CHANGED,
    DOMAIN_EVENTS.LECTURE_SUBSTITUTE_ASSIGNED,
    DOMAIN_EVENTS.SCHEDULE_EXCEPTION_CREATED,
    DOMAIN_EVENTS.TIMETABLE_ARCHIVED,
  ];
  for (const eventName of timetableLifecycleEvents) {
    eventBus.on(eventName, (evt) => {
      const p = evt.payload || {};
      cache.invalidate('t:');
      invalidateUserScope(p.targetEmails);
      for (const email of p.targetEmails || []) {
        notificationService.sendPersonalMessage(email, {
          type: eventName,
          eventId: p.eventId,
          collegeId: p.collegeId,
          resourceType: p.resourceType,
          resourceId: p.resourceId,
          summary: p.summary,
          timestamp: evt.timestamp,
        }).catch(() => { });
      }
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

  const attendanceCommandEvents = [
    DOMAIN_EVENTS.ATTENDANCE_RECORDED,
    DOMAIN_EVENTS.ATTENDANCE_BULK_RECORDED,
    DOMAIN_EVENTS.ATTENDANCE_FINALISED,
    DOMAIN_EVENTS.ATTENDANCE_VOIDED,
    DOMAIN_EVENTS.ATTENDANCE_REOPENED,
    DOMAIN_EVENTS.ATTENDANCE_IMPORTED,
    DOMAIN_EVENTS.ATTENDANCE_ANOMALY_DETECTED,
    DOMAIN_EVENTS.ATTENDANCE_RECONCILED,
    DOMAIN_EVENTS.SESSION_STARTED,
    DOMAIN_EVENTS.SESSION_PAUSED,
    DOMAIN_EVENTS.SESSION_RESUMED,
    DOMAIN_EVENTS.SESSION_ARCHIVED,
    DOMAIN_EVENTS.ATTENDANCE_POLICY_UPDATED,
    DOMAIN_EVENTS.ATTENDANCE_POLICY_RULE_CHANGED,
    DOMAIN_EVENTS.DISPUTE_ESCALATED,
  ];
  for (const eventName of attendanceCommandEvents) {
    eventBus.on(eventName, (evt) => {
      const p = evt.payload || {};
      cache.invalidate('t:');
      invalidateUserScope(p.targetEmails);
      for (const email of p.targetEmails || []) {
        notificationService.sendPersonalMessage(email, {
          type: eventName,
          eventId: p.eventId,
          collegeId: p.collegeId,
          resourceType: p.resourceType,
          resourceId: p.resourceId,
          summary: p.summary,
          timestamp: evt.timestamp,
        }).catch(() => { });
      }
      notificationService.broadcastLiveLogs({
        type: eventName,
        eventId: p.eventId,
        collegeId: p.collegeId,
        resourceType: p.resourceType,
        resourceId: p.resourceId,
        summary: p.summary,
        timestamp: evt.timestamp,
      }, p.collegeId || null).catch(() => { });
    });
  }
}

module.exports = {
  emitAdminDomainEvent,
  initAdminInterconnectionListeners,
  DOMAIN_EVENTS,
};
