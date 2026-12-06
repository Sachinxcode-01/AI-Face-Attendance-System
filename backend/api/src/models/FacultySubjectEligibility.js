'use strict';

const mongoose = require('mongoose');

const facultySubjectEligibilitySchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  faculty_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  faculty_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
  subject_name: { type: String, trim: true, default: '' },
  subject_code: { type: String, trim: true, uppercase: true, default: '' },
  category: { type: String, trim: true, default: 'core' },
  is_exceptional: { type: Boolean, default: false },
  qualification_note: { type: String, default: '' },
  effective_from: { type: Date, default: Date.now },
  effective_to: { type: Date, default: null },
  status: {
    type: String,
    enum: ['active', 'ended', 'archived'],
    default: 'active',
    index: true,
  },
  approved_by: { type: String, default: null },
  created_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

facultySubjectEligibilitySchema.index(
  { college_id: 1, faculty_user_id: 1, subject_id: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } }
);

module.exports = mongoose.model('FacultySubjectEligibility', facultySubjectEligibilitySchema, 'faculty_subject_eligibility');
