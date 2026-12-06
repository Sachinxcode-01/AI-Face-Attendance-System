'use strict';

const mongoose = require('mongoose');

const subjectRegistrationSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  offering_id: { type: mongoose.Schema.Types.ObjectId, ref: 'SubjectOffering', required: true, index: true },
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  subject_name: { type: String, trim: true, default: '' },
  subject_code: { type: String, trim: true, uppercase: true, default: '' },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  registration_category: {
    type: String,
    enum: ['compulsory', 'elective', 'lab', 'practical', 'repeat', 'additional'],
    default: 'compulsory',
  },
  is_exceptional: { type: Boolean, default: false },
  status: {
    type: String,
    enum: ['active', 'completed', 'dropped', 'removed', 'archived'],
    default: 'active',
    index: true,
  },
  registered_by: { type: String, default: null },
  dropped_at: { type: Date, default: null },
  drop_reason: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

subjectRegistrationSchema.index(
  { college_id: 1, enrolment_id: 1, offering_id: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } }
);
subjectRegistrationSchema.index({ college_id: 1, student_email: 1, status: 1 });

module.exports = mongoose.model('SubjectRegistration', subjectRegistrationSchema, 'subject_registrations');
