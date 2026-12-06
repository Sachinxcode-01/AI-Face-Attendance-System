'use strict';

const mongoose = require('mongoose');

const timetableVersionSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  name: { type: String, required: true, trim: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  academic_year_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', default: null },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  academic_year: { type: String, trim: true, default: '' },
  semester: { type: String, trim: true, default: '' },
  version_number: { type: Number, default: 1, min: 1 },
  parent_version_id: { type: mongoose.Schema.Types.ObjectId, ref: 'TimetableVersion', default: null },
  generation_job_id: { type: mongoose.Schema.Types.ObjectId, ref: 'GenerationJob', default: null },
  candidate_label: { type: String, default: null },
  status: {
    type: String,
    enum: ['draft', 'validated', 'pending_approval', 'approved', 'published', 'superseded', 'archived'],
    default: 'draft',
  },
  effective_from: { type: Date, default: null },
  effective_to: { type: Date, default: null },
  scheduled_publish_at: { type: Date, default: null },
  submitted_by: { type: String, default: null },
  submitted_at: { type: Date, default: null },
  approved_by: { type: String, default: null },
  approved_at: { type: Date, default: null },
  published_by: { type: String, default: null },
  published_at: { type: Date, default: null },
  archived_by: { type: String, default: null },
  archived_at: { type: Date, default: null },
  quality_summary: { type: mongoose.Schema.Types.Mixed, default: {} },
  validation_summary: { type: mongoose.Schema.Types.Mixed, default: { hard_violations: 0, issues: [] } },
  change_summary: { type: String, default: '' },
  created_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

timetableVersionSchema.index({ college_id: 1, status: 1, term_id: 1, section_id: 1 });
timetableVersionSchema.index({ college_id: 1, department_id: 1, academic_year: 1, version_number: -1 });

module.exports = mongoose.model('TimetableVersion', timetableVersionSchema, 'timetable_versions');
