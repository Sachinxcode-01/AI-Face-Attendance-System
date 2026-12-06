'use strict';

const mongoose = require('mongoose');

const programmeCompletionSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  curriculum_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Curriculum', default: null },
  cohort_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicCohort', default: null },
  final_enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', default: null },
  status: {
    type: String,
    enum: ['pending_review', 'completed', 'graduated', 'revoked', 'archived'],
    default: 'pending_review',
    index: true,
  },
  completion_date: { type: Date, default: null },
  graduation_recorded: { type: Boolean, default: false },
  graduation_date: { type: Date, default: null },
  certificate_reference: { type: String, trim: true, default: null },
  verification_evidence: { type: String, required: true, trim: true },
  alumni_access_enabled: { type: Boolean, default: true },
  summary: { type: mongoose.Schema.Types.Mixed, default: {} },
  approved_by: { type: String, required: true },
  approved_at: { type: Date, default: Date.now },
  graduated_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

programmeCompletionSchema.index(
  { college_id: 1, student_user_id: 1, programme_id: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['pending_review', 'completed', 'graduated'] } } }
);

module.exports = mongoose.model('ProgrammeCompletion', programmeCompletionSchema, 'programme_completions');
