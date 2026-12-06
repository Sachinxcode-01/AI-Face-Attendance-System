'use strict';

const mongoose = require('mongoose');

const academicTransferSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', required: true, index: true },
  transfer_type: {
    type: String,
    enum: ['section', 'department', 'programme', 'campus'],
    required: true,
    index: true,
  },
  from_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  to_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  impact_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  subject_mapping: { type: [mongoose.Schema.Types.Mixed], default: [] },
  effective_date: { type: Date, required: true, default: Date.now },
  reason: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: ['pending', 'approved', 'scheduled', 'executed', 'rejected', 'cancelled'],
    default: 'pending',
    index: true,
  },
  requested_by: { type: String, required: true },
  approved_by: { type: String, default: null },
  approved_at: { type: Date, default: null },
  executed_by: { type: String, default: null },
  executed_at: { type: Date, default: null },
  rejection_reason: { type: String, default: null },
  new_enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

academicTransferSchema.index({ college_id: 1, student_user_id: 1, created_at: -1 });
academicTransferSchema.index({ college_id: 1, status: 1, effective_date: 1 });

module.exports = mongoose.model('AcademicTransfer', academicTransferSchema, 'academic_transfers');
