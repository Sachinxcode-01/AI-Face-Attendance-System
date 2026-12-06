'use strict';

const mongoose = require('mongoose');

const studentIdentifierRecordSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true },
  enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', default: null, index: true },
  identifier_type: {
    type: String,
    enum: ['admission_number', 'registration_number', 'roll_number'],
    required: true,
    index: true,
  },
  identifier_value: { type: String, required: true, trim: true, uppercase: true },
  previous_value: { type: String, default: null },
  allocation_mode: {
    type: String,
    enum: ['manual', 'sequential', 'import'],
    default: 'manual',
  },
  is_current: { type: Boolean, default: true, index: true },
  assigned_by: { type: String, required: true },
  assigned_at: { type: Date, default: Date.now },
  reason: { type: String, default: '' },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

studentIdentifierRecordSchema.index(
  { college_id: 1, identifier_type: 1, identifier_value: 1 },
  { unique: true, partialFilterExpression: { is_current: true } }
);
studentIdentifierRecordSchema.index({ college_id: 1, student_user_id: 1, identifier_type: 1, assigned_at: -1 });

module.exports = mongoose.model('StudentIdentifierRecord', studentIdentifierRecordSchema, 'student_identifier_records');
