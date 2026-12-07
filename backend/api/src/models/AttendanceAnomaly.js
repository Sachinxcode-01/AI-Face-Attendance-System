'use strict';

const mongoose = require('mongoose');

const AttendanceAnomalySchema = new mongoose.Schema({
  college_id: { type: String, required: true, index: true },
  fingerprint: { type: String, required: true },
  anomaly_type: {
    type: String,
    enum: [
      'unclosed_session',
      'zero_attendance_session',
      'unrecorded_eligible_students',
      'rapid_duplicate_attempts',
      'low_confidence_burst',
      'orphan_record',
      'conflict_mismatch',
    ],
    required: true,
    index: true,
  },
  severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium', index: true },
  session_id: { type: String, index: true, default: null },
  attendance_id: { type: String, default: null },
  student_email: { type: String, default: null },
  subject: { type: String, default: null },
  department: { type: String, default: null },
  section: { type: String, default: null },
  status: { type: String, enum: ['open', 'acknowledged', 'resolved', 'dismissed'], default: 'open', index: true },
  summary: { type: String, required: true },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  detected_at: { type: Date, default: Date.now, index: -1 },
  detected_by: { type: String, default: 'system' },
  resolved_by: { type: String, default: null },
  resolved_at: { type: Date, default: null },
  resolution_note: { type: String, default: '' },
  updated_at: { type: Date, default: Date.now },
});

AttendanceAnomalySchema.index({ college_id: 1, fingerprint: 1 }, { unique: true });
AttendanceAnomalySchema.index({ college_id: 1, status: 1, severity: 1, detected_at: -1 });

module.exports = mongoose.model('AttendanceAnomaly', AttendanceAnomalySchema, 'attendance_anomalies');
