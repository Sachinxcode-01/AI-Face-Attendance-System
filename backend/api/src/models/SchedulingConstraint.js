'use strict';

const mongoose = require('mongoose');

const schedulingConstraintSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  name: { type: String, required: true, trim: true },
  is_default: { type: Boolean, default: false },
  hard_rules: {
    enforce_faculty_overlap: { type: Boolean, default: true },
    enforce_room_overlap: { type: Boolean, default: true },
    enforce_section_overlap: { type: Boolean, default: true },
    enforce_faculty_availability: { type: Boolean, default: true },
    enforce_workload_limit: { type: Boolean, default: true },
    enforce_room_capacity: { type: Boolean, default: true },
    enforce_lab_facility: { type: Boolean, default: true },
    respect_holidays: { type: Boolean, default: true },
    respect_locked_schedules: { type: Boolean, default: true },
    transition_buffer_minutes: { type: Number, default: 0, min: 0, max: 60 },
  },
  soft_weights: {
    minimise_student_gaps: { type: Number, default: 8, min: 0, max: 10 },
    minimise_faculty_gaps: { type: Number, default: 7, min: 0, max: 10 },
    distribute_across_week: { type: Number, default: 8, min: 0, max: 10 },
    avoid_consecutive_lectures: { type: Number, default: 6, min: 0, max: 10 },
    classroom_stability: { type: Number, default: 5, min: 0, max: 10 },
    prefer_morning_labs: { type: Number, default: 6, min: 0, max: 10 },
    max_consecutive_hours: { type: Number, default: 3, min: 1, max: 8 },
  },
  status: {
    type: String,
    enum: ['active', 'archived'],
    default: 'active',
  },
  created_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

schedulingConstraintSchema.index({ college_id: 1, status: 1 });

module.exports = mongoose.model('SchedulingConstraint', schedulingConstraintSchema, 'scheduling_constraints');
