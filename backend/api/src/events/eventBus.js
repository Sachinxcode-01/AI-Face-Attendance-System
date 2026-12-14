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
  CAMPUS_UPDATED: 'campus.updated',
  CAMPUS_ARCHIVED: 'campus.archived',
  DEPARTMENT_CREATED: 'department.created',
  DEPARTMENT_UPDATED: 'department.updated',
  DEPARTMENT_ARCHIVED: 'department.archived',
  PROGRAMME_UPDATED: 'programme.updated',
  CURRICULUM_PUBLISHED: 'curriculum.published',
  SUBJECT_UPDATED: 'subject.updated',
  SUBJECT_ARCHIVED: 'subject.archived',
  SUBJECT_OFFERING_CREATED: 'subject-offering.created',
  SUBJECT_OFFERING_CLOSED: 'subject-offering.closed',
  SECTION_UPDATED: 'section.updated',
  SECTION_ARCHIVED: 'section.archived',
  CLASSROOM_AVAILABILITY_CHANGED: 'classroom.availability.changed',
  ACADEMIC_YEAR_ACTIVATED: 'academic-year.activated',
  ACADEMIC_YEAR_CLOSED: 'academic-year.closed',
  ACADEMIC_TERM_ACTIVATED: 'academic-term.activated',
  ACADEMIC_TERM_CLOSED: 'academic-term.closed',
  CALENDAR_PUBLISHED: 'calendar.published',
  HOLIDAY_UPDATED: 'holiday.updated',
  STUDENT_ADMITTED: 'student.admitted',
  STUDENT_ADMISSION_UPDATED: 'student.admission.updated',
  ENROLMENT_CREATED: 'enrolment.created',
  ENROLMENT_ACTIVATED: 'enrolment.activated',
  ENROLMENT_UPDATED: 'enrolment.updated',
  ENROLMENT_COMPLETED: 'enrolment.completed',
  ENROLMENT_WITHDRAWN: 'enrolment.withdrawn',
  STUDENT_SECTION_ASSIGNED: 'student.section.assigned',
  STUDENT_SECTION_TRANSFERRED: 'student.section.transferred',
  STUDENT_PROGRAMME_TRANSFERRED: 'student.programme.transferred',
  STUDENT_CAMPUS_TRANSFERRED: 'student.campus.transferred',
  SUBJECT_REGISTRATION_CREATED: 'subject.registration.created',
  SUBJECT_REGISTRATION_ENDED: 'subject.registration.ended',
  STUDENT_PROGRESSION_APPROVED: 'student.progression.approved',
  STUDENT_PROMOTED: 'student.promoted',
  STUDENT_REPEAT_ENROLMENT_CREATED: 'student.repeat-enrolment.created',
  STUDENT_ACADEMIC_HOLD_CREATED: 'student.academic-hold.created',
  STUDENT_ACADEMIC_HOLD_RESOLVED: 'student.academic-hold.resolved',
  STUDENT_READMITTED: 'student.readmitted',
  STUDENT_PROGRAMME_COMPLETED: 'student.programme.completed',
  STUDENT_GRADUATION_RECORDED: 'student.graduation.recorded',
  FACULTY_DEPARTMENT_ASSIGNED: 'faculty.department.assigned',
  FACULTY_DEPARTMENT_TRANSFERRED: 'faculty.department.transferred',
  FACULTY_SUBJECT_ELIGIBILITY_UPDATED: 'faculty.subject.eligibility.updated',
  FACULTY_ASSIGNMENT_CREATED: 'faculty.assignment.created',
  FACULTY_ASSIGNMENT_UPDATED: 'faculty.assignment.updated',
  FACULTY_ASSIGNMENT_ACTIVATED: 'faculty.assignment.activated',
  FACULTY_ASSIGNMENT_REVOKED: 'faculty.assignment.revoked',
  FACULTY_ASSIGNMENT_COMPLETED: 'faculty.assignment.completed',
  FACULTY_ASSIGNMENT_ARCHIVED: 'faculty.assignment.archived',
  FACULTY_COORDINATOR_ASSIGNED: 'faculty.coordinator.assigned',
  FACULTY_HOD_ASSIGNED: 'faculty.department-head.assigned',
  FACULTY_AVAILABILITY_UPDATED: 'faculty.availability.updated',
  FACULTY_WORKLOAD_POLICY_UPDATED: 'faculty.workload.policy.updated',
  FACULTY_SUBSTITUTE_ASSIGNED: 'faculty.substitute.assigned',
  FACULTY_SUBSTITUTE_CANCELLED: 'faculty.substitute.cancelled',
  FACULTY_SUBSTITUTE_COMPLETED: 'faculty.substitute.completed',
  FACULTY_TEMPORARY_ACTIVATED: 'faculty.temporary-assignment.activated',
  FACULTY_REPLACEMENT_COMPLETED: 'faculty.replacement.completed',
  TIMETABLE_CREATED: 'timetable.created',
  TIMETABLE_DRAFT_UPDATED: 'timetable.draft.updated',
  TIMETABLE_GENERATION_COMPLETED: 'timetable.generation.completed',
  TIMETABLE_VALIDATED: 'timetable.validated',
  TIMETABLE_PUBLISHED: 'timetable.published',
  TIMETABLE_VERSION_SUPERSEDED: 'timetable.version.superseded',
  LECTURE_CREATED: 'lecture.created',
  LECTURE_RESCHEDULED: 'lecture.rescheduled',
  LECTURE_CANCELLED: 'lecture.cancelled',
  LECTURE_RESTORED: 'lecture.restored',
  LECTURE_CLASSROOM_CHANGED: 'lecture.classroom.changed',
  LECTURE_SUBSTITUTE_ASSIGNED: 'lecture.substitute.assigned',
  SCHEDULE_EXCEPTION_CREATED: 'schedule.exception.created',
  TIMETABLE_ARCHIVED: 'timetable.archived',
  ATTENDANCE_BULK_RECORDED: 'attendance.bulk_recorded',
  ATTENDANCE_VOIDED: 'attendance.voided',
  ATTENDANCE_REOPENED: 'attendance.reopened',
  ATTENDANCE_IMPORTED: 'attendance.imported',
  ATTENDANCE_ANOMALY_DETECTED: 'attendance.anomaly.detected',
  ATTENDANCE_RECONCILED: 'attendance.reconciled',
  SESSION_PAUSED: 'session.paused',
  SESSION_RESUMED: 'session.resumed',
  SESSION_ARCHIVED: 'session.archived',
  ATTENDANCE_POLICY_UPDATED: 'attendance.policy.updated',
  ATTENDANCE_POLICY_RULE_CHANGED: 'attendance.policy.rule_changed',
  DISPUTE_ESCALATED: 'dispute.escalated',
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
