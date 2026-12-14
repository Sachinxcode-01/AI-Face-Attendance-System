'use strict';

const mongoose = require('mongoose');

const AttendancePolicyRuleSchema = new mongoose.Schema({
  college_id: { type: String, required: true, index: true },
  scope: {
    type: String,
    enum: ['department', 'programme', 'subject', 'semester'],
    required: true,
    index: true,
  },
  scope_value: { type: String, required: true, trim: true },
  min_percentage: { type: Number, required: true, min: 0, max: 100 },
  warning_percentage: { type: Number, min: 0, max: 100, default: null },
  late_counts_as_present: { type: Boolean, default: true },
  excused_counts_as_present: { type: Boolean, default: true },
  approved_leave_counts_as_present: { type: Boolean, default: false },
  half_day_weight: { type: Number, min: 0, max: 1, default: 0.5 },
  status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
  reason: { type: String, default: '' },
  version: { type: Number, default: 1 },
  updated_by: { type: String, required: true },
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date, default: Date.now },
});

AttendancePolicyRuleSchema.index({ college_id: 1, scope: 1, scope_value: 1, status: 1 });

module.exports = mongoose.model('AttendancePolicyRule', AttendancePolicyRuleSchema, 'attendance_policy_rules');
