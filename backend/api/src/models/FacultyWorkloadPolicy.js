'use strict';

const mongoose = require('mongoose');

const facultyWorkloadPolicySchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
  name: { type: String, required: true, trim: true },
  faculty_category: {
    type: String,
    enum: ['all', 'regular', 'part_time', 'visiting'],
    default: 'all',
    index: true,
  },
  standard_weekly_hours: { type: Number, default: 16, min: 1, max: 60 },
  max_weekly_hours: { type: Number, default: 22, min: 1, max: 70 },
  min_weekly_hours: { type: Number, default: 4, min: 0, max: 40 },
  daily_limit_hours: { type: Number, default: 6, min: 1, max: 14 },
  max_consecutive_hours: { type: Number, default: 3, min: 1, max: 8 },
  theory_weight: { type: Number, default: 1.0, min: 0.25, max: 3 },
  practical_weight: { type: Number, default: 1.0, min: 0.25, max: 3 },
  admin_responsibility_hours: { type: Number, default: 2, min: 0, max: 20 },
  substitute_counts_toward_limit: { type: Boolean, default: true },
  effective_date: { type: Date, default: Date.now },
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

facultyWorkloadPolicySchema.index({ college_id: 1, department_id: 1, faculty_category: 1, status: 1 });

module.exports = mongoose.model('FacultyWorkloadPolicy', facultyWorkloadPolicySchema, 'faculty_workload_policies');
