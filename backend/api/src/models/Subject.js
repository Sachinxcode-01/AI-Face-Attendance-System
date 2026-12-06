'use strict';

const mongoose = require('mongoose');

const subjectSchema = new mongoose.Schema({
  college_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'College',
    required: true,
    index: true,
  },
  department_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    required: true,
    index: true,
  },
  course_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    default: null,
    index: true,
  },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, uppercase: true, trim: true },
  semester: { type: Number, default: 1, min: 1, max: 12 },
  category: {
    type: String,
    trim: true,
    default: 'core',
  },
  description: { type: String, default: '' },
  delivery_mode: {
    type: String,
    enum: ['theory', 'practical', 'hybrid'],
    default: 'theory',
  },
  theory_hours: { type: Number, default: 3, min: 0 },
  practical_hours: { type: Number, default: 0, min: 0 },
  credits: { type: Number, default: 3, min: 0, max: 20 },
  applicable_programmes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
  attendance_threshold: { type: Number, default: null, min: 0, max: 100 },
  assigned_teachers: { type: [String], default: [] },
  assigned_sections: { type: [String], default: [] },
  status: {
    type: String,
    enum: ['active', 'inactive', 'archived'],
    default: 'active',
    index: true,
  },
  archived_at: { type: Date, default: null },
  policy_version: { type: Number, default: 1 },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

subjectSchema.index({ college_id: 1, code: 1 }, { unique: true });
subjectSchema.index({ college_id: 1, department_id: 1, status: 1 });

module.exports = mongoose.model('Subject', subjectSchema, 'subjects');
