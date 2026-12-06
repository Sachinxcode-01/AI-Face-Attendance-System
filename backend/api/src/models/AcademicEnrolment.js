'use strict';

const mongoose = require('mongoose');

const academicEnrolmentSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  admission_id: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentAdmission', default: null, index: true },
  previous_enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', default: null },
  enrolment_type: {
    type: String,
    enum: ['initial', 'promoted', 'repeat', 'transfer', 'readmission'],
    default: 'initial',
  },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  curriculum_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Curriculum', default: null },
  cohort_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicCohort', default: null, index: true },
  academic_year_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', default: null },
  academic_year: { type: String, trim: true, default: '' },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null, index: true },
  semester_number: { type: Number, required: true, min: 1, max: 12 },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null, index: true },
  roll_number: { type: String, trim: true, uppercase: true, default: null },
  start_date: { type: Date, default: Date.now },
  end_date: { type: Date, default: null },
  status: {
    type: String,
    enum: [
      'draft',
      'pending_approval',
      'active',
      'on_hold',
      'temporary_break',
      'withdrawn',
      'transferred',
      'completed',
      'archived',
    ],
    default: 'draft',
    index: true,
  },
  status_reason: { type: String, default: '' },
  activated_by: { type: String, default: null },
  activated_at: { type: Date, default: null },
  archived_at: { type: Date, default: null },
  archived_by: { type: String, default: null },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

academicEnrolmentSchema.index({ college_id: 1, student_user_id: 1, status: 1, start_date: -1 });
academicEnrolmentSchema.index({ college_id: 1, section_id: 1, status: 1 });
academicEnrolmentSchema.index(
  { college_id: 1, student_user_id: 1, term_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      term_id: { $type: 'objectId' },
      status: { $in: ['active', 'pending_approval', 'on_hold', 'temporary_break'] },
    },
  }
);
academicEnrolmentSchema.index(
  { college_id: 1, student_user_id: 1, programme_id: 1, semester_number: 1, academic_year: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['active', 'pending_approval', 'on_hold', 'temporary_break'] },
    },
  }
);
academicEnrolmentSchema.index(
  { college_id: 1, roll_number: 1, academic_year: 1 },
  {
    unique: true,
    partialFilterExpression: {
      roll_number: { $type: 'string', $gt: '' },
      status: { $in: ['active', 'pending_approval', 'on_hold', 'temporary_break'] },
    },
  }
);

module.exports = mongoose.model('AcademicEnrolment', academicEnrolmentSchema, 'academic_enrolments');
