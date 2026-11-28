'use strict';

module.exports = {
  async up(db) {
    // Ensure unique attendance constraint (one record per student per session)
    await db.collection('attendances').createIndex(
      { student_email: 1, session_id: 1 },
      { unique: true, background: true }
    );
    // Ensure unique guardian relationship constraint
    await db.collection('guardianrelationships').createIndex(
      { parent_email: 1, student_email: 1 },
      { unique: true, background: true }
    );
    // Safe backfill of lifecycle_status on existing colleges without touching academic data
    await db.collection('colleges').updateMany(
      { lifecycle_status: { $exists: false } },
      [{ $set: { lifecycle_status: { $cond: [{ $eq: ['$is_active', false] }, 'suspended', 'active'] } } }]
    );
  },
  async down() {
    // Non-destructive rollback: indexes and lifecycle_status are safe to retain
  },
};
