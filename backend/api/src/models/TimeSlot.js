'use strict';

const mongoose = require('mongoose');

const SLOT_CATEGORIES = [
  'lecture',
  'practical',
  'laboratory',
  'tutorial',
  'break',
  'lunch',
  'non_teaching',
  'custom',
];

const timeSlotSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  name: { type: String, required: true, trim: true },
  code: { type: String, trim: true, uppercase: true, default: '' },
  start_time: { type: String, required: true, trim: true },
  end_time: { type: String, required: true, trim: true },
  start_minutes: { type: Number, required: true, min: 0, max: 1439 },
  end_minutes: { type: Number, required: true, min: 1, max: 1440 },
  duration_minutes: { type: Number, required: true, min: 5, max: 480 },
  category: { type: String, enum: SLOT_CATEGORIES, default: 'lecture' },
  applicable_days: {
    type: [String],
    default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  },
  is_teaching: { type: Boolean, default: true },
  display_order: { type: Number, default: 1 },
  status: {
    type: String,
    enum: ['draft', 'active', 'inactive', 'archived'],
    default: 'active',
  },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

timeSlotSchema.index({ college_id: 1, campus_id: 1, status: 1, start_minutes: 1 });

module.exports = mongoose.model('TimeSlot', timeSlotSchema, 'time_slots');
