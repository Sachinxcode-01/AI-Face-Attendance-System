'use strict';

const { EventEmitter } = require('events');

const DOMAIN_EVENTS = Object.freeze({
  ATTENDANCE_RECORDED: 'attendance.recorded',
  ATTENDANCE_CORRECTED: 'attendance.corrected',
  ATTENDANCE_FINALISED: 'attendance.finalised',
  SESSION_STARTED: 'session.started',
  SESSION_CLOSED: 'session.closed',
  TIMETABLE_UPDATED: 'timetable.updated',
  LEAVE_STATUS_CHANGED: 'leave.status_changed',
  DISPUTE_STATUS_CHANGED: 'dispute.status_changed',
  NOTIFICATION_CREATED: 'notification.created',
  GUARDIAN_REVOKED: 'guardian.revoked',
  DEVICE_STATUS_CHANGED: 'device.status_changed',
  INSTITUTION_STATUS_CHANGED: 'institution.status_changed',
  USER_CREATED: 'user.created',
  USER_UPDATED: 'user.updated',
  MEMBERSHIP_SUSPENDED: 'membership.suspended',
  MEMBERSHIP_REACTIVATED: 'membership.reactivated',
  MEMBERSHIP_ARCHIVED: 'membership.archived',
  MEMBERSHIP_RESTORED: 'membership.restored',
  USER_ROLE_ASSIGNED: 'user.role.assigned',
  USER_ROLE_REVOKED: 'user.role.revoked',
  STUDENT_TRANSFERRED: 'student.transferred',
  TEACHER_ASSIGNMENT_CHANGED: 'teacher.assignment_changed',
  GUARDIAN_RELATIONSHIP_CHANGED: 'guardian.relationship.changed',
});

class DomainEventBus extends EventEmitter {
  publish(eventName, payload = {}) {
    const eventEnvelope = {
      event: eventName,
      timestamp: new Date().toISOString(),
      payload,
    };
    const listeners = this.listeners(eventName);
    for (const listener of listeners) {
      Promise.resolve()
        .then(() => listener(eventEnvelope))
        .catch((err) => {
          console.error(`[EventBus] Listener error for ${eventName}:`, err?.message || err);
        });
    }
    return eventEnvelope;
  }
}

const eventBus = new DomainEventBus();
eventBus.setMaxListeners(50);

module.exports = { eventBus, DOMAIN_EVENTS };
