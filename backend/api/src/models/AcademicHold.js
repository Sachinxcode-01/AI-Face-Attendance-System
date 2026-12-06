'use strict';

const mongoose = require('mongoose');

const academicHoldSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', default: null },
  category: {
    type: String,
    enum: ['incomplete_info', 'pending_approval', 'registration_conflict', 'institutional_review', 'administrative'],
    default: 'administrative',
  },
  blocked_operations: {
    type: [String],
    enum: ['attendance', 'promotion', 'transfer', 'registration', 'completion', 'graduation'],
    default: ['promotion'],
  },
  reason: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: ['active', 'resolved', 'removed'],
    default: 'active',
    index: true,
  },
  created_by: { type: String, required: true },
  resolved_by: { type: String, default: null },
  resolved_at: { type: Date, default: null },
  resolution_note: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

academicHoldSchema.index({ college_id: 1, student_user_id: 1, status: 1 });

module.exports = mongoose.model('AcademicHold', academicHoldSchema, 'academic_holds');
