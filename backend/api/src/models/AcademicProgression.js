'use strict';

const mongoose = require('mongoose');

const academicProgressionSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  batch_id: { type: String, required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true },
  progression_type: {
    type: String,
    enum: ['promotion', 'repeat', 'readmission'],
    default: 'promotion',
    index: true,
  },
  from_enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', default: null },
  to_enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', default: null },
  from_semester: { type: Number, default: null },
  to_semester: { type: Number, required: true },
  target_term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  target_section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  target_academic_year: { type: String, default: '' },
  eligibility_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  scheduled_for: { type: Date, default: null },
  reason: { type: String, default: '' },
  idempotency_key: { type: String, default: null },
  status: {
    type: String,
    enum: ['preview', 'approved', 'scheduled', 'executed', 'failed', 'cancelled'],
    default: 'approved',
    index: true,
  },
  error_detail: { type: String, default: null },
  approved_by: { type: String, default: null },
  approved_at: { type: Date, default: null },
  executed_by: { type: String, default: null },
  executed_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

academicProgressionSchema.index({ college_id: 1, student_user_id: 1, created_at: -1 });
academicProgressionSchema.index(
  { college_id: 1, idempotency_key: 1 },
  { unique: true, partialFilterExpression: { idempotency_key: { $type: 'string', $gt: '' } } }
);

module.exports = mongoose.model('AcademicProgression', academicProgressionSchema, 'academic_progressions');
