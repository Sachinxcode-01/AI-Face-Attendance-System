'use strict';

module.exports = {
  async up(db) {
    // Ensure partial unique indexes exist before faculty writes begin on empty/fresh databases
    await db.collection('faculty_department_assignments').createIndex(
      { college_id: 1, faculty_user_id: 1, department_id: 1, role_type: 1 },
      { unique: true, partialFilterExpression: { status: { $in: ['active', 'scheduled'] } } }
    );
    await db.collection('faculty_department_assignments').createIndex(
      { college_id: 1, department_id: 1, status: 1 }
    );
    await db.collection('faculty_subject_eligibility').createIndex(
      { college_id: 1, faculty_user_id: 1, subject_id: 1 },
      { unique: true, partialFilterExpression: { status: 'active' } }
    );
  },
  async down() {
    // Non-destructive rollback: partial unique indexes are safe to retain
  },
};
