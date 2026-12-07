'use strict';

const mongoose = require('mongoose');

const ReconciliationAuditEntrySchema = new mongoose.Schema({
  action: { type: String, required: true },
  actor_email: { type: String, required: true },
  note: { type: String, default: '' },
  timestamp: { type: Date, default: Date.now },
}, { _id: false });

const AttendanceReconciliationSchema = new mongoose.Schema({
  college_id: { type: String, required: true, index: true },
  fingerprint: { type: String, required: true },
  session_id: { type: String, required: true, index: true },
  attendance_id: { type: String, default: null },
  student_email: { type: String, required: true, index: true },
  subject: { type: String, default: '' },
  section: { type: String, default: '' },
  discrepancy_type: {
    type: String,
    enum: ['unrecorded_eligible', 'source_conflict', 'low_confidence_verification', 'post_session_sync', 'manual_audit'],
    default: 'unrecorded_eligible',
    index: true,
  },
  detected_source_a: { type: String, default: 'timetable_roster' },
  status_a: { type: String, default: 'Unrecorded' },
  detected_source_b: { type: String, default: 'attendance_ledger' },
  status_b: { type: String, default: 'Missing' },
  status: { type: String, enum: ['pending', 'in_review', 'reconciled', 'rejected'], default: 'pending', index: true },
  resolved_status: { type: String, default: null },
  resolution_reason: { type: String, default: '' },
  reconciled_by: { type: String, default: null },
  reconciled_at: { type: Date, default: null },
  audit_trail: { type: [ReconciliationAuditEntrySchema], default: [] },
  created_at: { type: Date, default: Date.now, index: -1 },
  updated_at: { type: Date, default: Date.now },
});

AttendanceReconciliationSchema.index({ college_id: 1, fingerprint: 1 }, { unique: true });
AttendanceReconciliationSchema.index({ college_id: 1, status: 1, created_at: -1 });

module.exports = mongoose.model('AttendanceReconciliation', AttendanceReconciliationSchema, 'attendance_reconciliations');
