'use strict';

const mongoose = require('mongoose');

const cohortSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  curriculum_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Curriculum', default: null },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  name: { type: String, required: true, trim: true }, // e.g. "B.E. CSE 2026-2030"
  code: { type: String, required: true, uppercase: true, trim: true },
  admission_year: { type: Number, required: true },
  expected_completion_year: { type: Number, required: true },
  current_semester: { type: Number, default: 1, min: 1, max: 12 },
  status: {
    type: String,
    enum: ['active', 'completed', 'closed', 'archived'],
    default: 'active',
    index: true,
  },
  closed_at: { type: Date, default: null },
  archived_at: { type: Date, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

cohortSchema.index({ college_id: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('AcademicCohort', cohortSchema, 'academic_cohorts');
