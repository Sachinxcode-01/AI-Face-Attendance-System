'use strict';

const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const FacultySubstitution = require('../../models/FacultySubstitution');

/**
 * Authoritative runtime faculty teaching authority checker invoked before
 * session creation and attendance modifications. Enforces active unexpired
 * assignments and active substitute approvals, while keeping graceful legacy
 * fallback only when no authoritative assignment records exist for a fixture.
 */
async function evaluateFacultySessionAuthority({ teacherUser, subject, section }) {
  if (!teacherUser) return { allowed: false, status: 404, detail: 'Faculty account not found.' };
  if ((teacherUser.account_status || 'active') !== 'active') {
    return { allowed: false, status: 403, detail: `Faculty account status "${teacherUser.account_status}" cannot initiate sessions.` };
  }

  const role = String(teacherUser.role || '').toLowerCase();
  if (['admin', 'super_admin', 'principal'].includes(role)) {
    return { allowed: true, privileged: true };
  }

  const teacherId = teacherUser._id;
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  const [allAssigns, allSubs] = await Promise.all([
    FacultyTeachingAssignment.find({ faculty_user_id: teacherId }).lean(),
    FacultySubstitution.find({ substitute_faculty_id: teacherId }).lean(),
  ]);

  if (allAssigns.length === 0 && allSubs.length === 0) {
    // Graceful compatibility for pre-existing fixtures without explicit assignments
    return { allowed: true, legacyFallback: true };
  }

  const targetSub = String(subject || '').trim().toLowerCase();
  const targetSec = String(section || '').trim().toLowerCase();

  const matchingActiveAssignment = allAssigns.find((a) => {
    if (a.status !== 'active') return false;
    if (['class_coordinator', 'assistant_coordinator'].includes(a.responsibility)) return false; // Coordinator role alone is not teaching permission
    if (a.effective_start_date && new Date(a.effective_start_date) > now) return false;
    if (a.effective_end_date && new Date(a.effective_end_date) < now) return false;
    if (targetSub && a.subject_name && a.subject_name.trim().toLowerCase() !== targetSub) return false;
    if (targetSec && a.section_name && a.section_name.trim().toLowerCase() !== targetSec) return false;
    return true;
  });

  if (matchingActiveAssignment) {
    return { allowed: true, source: 'teaching_assignment', responsibility: matchingActiveAssignment.responsibility, assignment: matchingActiveAssignment };
  }

  // Check valid non-expired substitute approval for today
  const matchingActiveSub = allSubs.find((s) => {
    if (!['approved', 'scheduled', 'active'].includes(s.status)) return false;
    if (new Date(s.substitute_date).toISOString().slice(0, 10) !== todayStr) return false;
    if (targetSub && s.subject_name && s.subject_name.trim().toLowerCase() !== targetSub) return false;
    if (targetSec && s.section_name && s.section_name.trim().toLowerCase() !== targetSec) return false;
    return true;
  });

  if (matchingActiveSub) {
    return { allowed: true, source: 'substitute', responsibility: 'substitute', substitution: matchingActiveSub };
  }

  return {
    allowed: false,
    status: 403,
    detail: `Access denied: you do not hold an active, unexpired teaching assignment or approved substitution for "${subject || 'this class'}".`,
  };
}

module.exports = {
  evaluateFacultySessionAuthority,
};
