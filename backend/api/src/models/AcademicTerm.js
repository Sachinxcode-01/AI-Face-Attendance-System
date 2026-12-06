'use strict';

const mongoose = require('mongoose');

const academicTermSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  academic_year_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', default: null, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null, index: true },
  curriculum_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Curriculum', default: null },
  name: { type: String, required: true, trim: true }, // e.g., "Semester 1 (Odd 2026)"
  term_number: { type: Number, default: 1, min: 1, max: 12 },
  term_type: { type: String, enum: ['semester', 'trimester', 'quarter', 'annual', 'custom'], default: 'semester' },
  academic_year: { type: String, required: true, trim: true },
  start_date: { type: Date, required: true },
  end_date: { type: Date, required: true },
  exam_start_date: { type: Date, default: null },
  exam_end_date: { type: Date, default: null },
  attendance_finalisation_deadline: { type: Date, default: null },
  status: {
    type: String,
    enum: ['draft', 'active', 'closing', 'closed', 'archived'],
    default: 'draft',
    index: true,
  },
  activated_at: { type: Date, default: null },
  closed_at: { type: Date, default: null },
  archived_at: { type: Date, default: null },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

academicTermSchema.index({ college_id: 1, academic_year: 1, name: 1 });

module.exports = mongoose.model('AcademicTerm', academicTermSchema, 'academic_terms');
