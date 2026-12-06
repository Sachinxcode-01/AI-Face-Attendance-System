'use strict';

const mongoose = require('mongoose');

const subjectOfferingSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null, index: true },
  academic_year_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', default: null },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null, index: true },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null, index: true },
  cohort_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicCohort', default: null },
  curriculum_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Curriculum', default: null },
  academic_year: { type: String, default: '' },
  semester: { type: Number, default: 1 },
  section_name: { type: String, default: '' },
  teacher_email: { type: String, default: null, lowercase: true, trim: true, index: true },
  attendance_threshold: { type: Number, default: null },
  policy_version: { type: Number, default: 1 },
  status: {
    type: String,
    enum: ['draft', 'active', 'closed', 'archived'],
    default: 'active',
    index: true,
  },
  closed_at: { type: Date, default: null },
  archived_at: { type: Date, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

subjectOfferingSchema.index({ college_id: 1, subject_id: 1, term_id: 1, section_id: 1 });

module.exports = mongoose.model('SubjectOffering', subjectOfferingSchema, 'subject_offerings');
