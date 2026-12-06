'use strict';

const mongoose = require('mongoose');

const curriculumSubjectSchema = new mongoose.Schema({
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  semester: { type: Number, default: 1, min: 1, max: 12 },
  is_elective: { type: Boolean, default: false },
  credits: { type: Number, default: 3 },
  theory_hours: { type: Number, default: 3 },
  practical_hours: { type: Number, default: 0 },
}, { _id: false });

const curriculumSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  name: { type: String, required: true, trim: true },
  version_label: { type: String, required: true, trim: true }, // e.g., "2026" or "R26"
  effective_academic_year: { type: String, default: '2026-2027' },
  regulations: { type: String, default: '' },
  min_credits: { type: Number, default: 160 },
  subjects: { type: [curriculumSubjectSchema], default: [] },
  status: {
    type: String,
    enum: ['draft', 'validated', 'published', 'archived'],
    default: 'draft',
    index: true,
  },
  published_at: { type: Date, default: null },
  published_by: { type: String, default: null },
  archived_at: { type: Date, default: null },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

curriculumSchema.index({ college_id: 1, programme_id: 1, version_label: 1 }, { unique: true });

module.exports = mongoose.model('Curriculum', curriculumSchema, 'curricula');
