'use strict';

const mongoose = require('mongoose');

const UnlockHistorySchema = new mongoose.Schema({
  unlocked_by: { type: String, required: true },
  unlocked_at: { type: Date, default: Date.now },
  reason: { type: String, required: true },
}, { _id: false });

const AttendanceFinalisationLockSchema = new mongoose.Schema({
  college_id: { type: String, required: true, index: true },
  scope: {
    type: String,
    enum: ['session', 'section', 'subject', 'date_range', 'academic_term', 'academic_year'],
    required: true,
    index: true,
  },
  scope_ref_id: { type: String, default: null },
  academic_year_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', default: null },
  academic_term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  department: { type: String, default: null },
  section: { type: String, default: null },
  subject: { type: String, default: null },
  start_date: { type: Date, default: null },
  end_date: { type: Date, default: null },
  status: { type: String, enum: ['finalised', 'reopened'], default: 'finalised', index: true },
  locked_session_count: { type: Number, default: 0 },
  locked_record_count: { type: Number, default: 0 },
  locked_by: { type: String, required: true },
  locked_at: { type: Date, default: Date.now, index: -1 },
  reason: { type: String, required: true },
  unlock_history: { type: [UnlockHistorySchema], default: [] },
  updated_at: { type: Date, default: Date.now },
});

AttendanceFinalisationLockSchema.index({ college_id: 1, scope: 1, status: 1, locked_at: -1 });

module.exports = mongoose.model('AttendanceFinalisationLock', AttendanceFinalisationLockSchema, 'attendance_finalisation_locks');
