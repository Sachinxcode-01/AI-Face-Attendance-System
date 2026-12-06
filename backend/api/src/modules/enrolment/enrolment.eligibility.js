'use strict';

const mongoose = require('mongoose');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const AcademicHold = require('../../models/AcademicHold');
const SubjectRegistration = require('../../models/SubjectRegistration');
const Section = require('../../models/Section');

/**
 * Authoritative attendance eligibility verifier grounded in institutional
 * AcademicEnrolment, AcademicHold, Section, and SubjectRegistration state.
 * Preserves legacy behavior for raw pre-enrolment User fixtures while strictly
 * enforcing lifecycle rules whenever authoritative enrolment/hold records exist.
 */
async function evaluateAttendanceEligibility({ studentUser, session }) {
  if (!studentUser || !session) return { allowed: false, status: 400, detail: 'Student and session are required.' };
  if ((studentUser.account_status || 'active') !== 'active') {
    return { allowed: false, status: 403, detail: `Account status "${studentUser.account_status}" is not eligible for attendance.` };
  }

  const now = new Date();
  const studentId = studentUser._id;

  // 1. Academic Holds blocking attendance apply immediately regardless of enrolment source
  const holds = await AcademicHold.find({
    student_user_id: studentId,
    status: 'active',
    blocked_operations: 'attendance',
  }).lean();
  if (holds.length > 0) {
    return {
      allowed: false,
      status: 403,
      detail: `Attendance blocked by active academic hold: ${holds.map((h) => h.reason).join('; ')}`,
    };
  }

  // 2. Check authoritative enrolment records if any exist for this student
  const enrolments = await AcademicEnrolment.find({ student_user_id: studentId }).lean();
  if (enrolments.length === 0) {
    // Legacy compatibility: fallback to User snapshot match when student has no AcademicEnrolment yet
    if (session.section && studentUser.section && String(studentUser.section).trim().toUpperCase() !== String(session.section).trim().toUpperCase()) {
      return { allowed: false, status: 403, detail: `Attendance denied: session is for section "${session.section}" (enrolled in "${studentUser.section}").` };
    }
    return { allowed: true, legacyFallback: true };
  }

  const activeEnr = enrolments.find(
    (e) =>
      e.status === 'active' &&
      (!e.start_date || new Date(e.start_date) <= now) &&
      (!e.end_date || new Date(e.end_date) >= now)
  );

  if (!activeEnr) {
    const latest = enrolments.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0];
    return {
      allowed: false,
      status: 403,
      detail: `Student has no active academic enrolment eligible for attendance (latest status: ${latest?.status || 'none'}).`,
    };
  }

  if (session.section && activeEnr.section_id && mongoose.Types.ObjectId.isValid(activeEnr.section_id)) {
    const sec = await Section.findById(activeEnr.section_id, 'name').lean();
    if (sec && String(sec.name).trim().toUpperCase() !== String(session.section).trim().toUpperCase()) {
      return {
        allowed: false,
        status: 403,
        detail: `Attendance denied: session belongs to section "${session.section}", student is assigned to "${sec.name}".`,
      };
    }
  }

  if (session.subject) {
    const regs = await SubjectRegistration.find({
      enrolment_id: activeEnr._id,
      status: 'active',
    }, 'subject_name subject_code').lean();
    if (regs.length > 0) {
      const targetSub = String(session.subject).trim().toLowerCase();
      const targetCode = String(session.subject_code || '').trim().toLowerCase();
      const matched = regs.some(
        (r) =>
          String(r.subject_name || '').trim().toLowerCase() === targetSub ||
          (targetCode && String(r.subject_code || '').trim().toLowerCase() === targetCode)
      );
      if (!matched) {
        return {
          allowed: false,
          status: 403,
          detail: `Attendance denied: student is not registered for subject offering "${session.subject}".`,
        };
      }
    }
  }

  return { allowed: true, enrolment: activeEnr };
}

module.exports = {
  evaluateAttendanceEligibility,
};
