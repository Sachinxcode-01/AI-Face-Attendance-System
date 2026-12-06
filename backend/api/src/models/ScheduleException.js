'use strict';

const mongoose = require('mongoose');

const scheduleExceptionSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  timetable_version_id: { type: mongoose.Schema.Types.ObjectId, ref: 'TimetableVersion', default: null },
  occurrence_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduledOccurrence', default: null },
  rule_id: { type: mongoose.Schema.Types.ObjectId, ref: 'RecurringScheduleRule', default: null },
  exception_type: {
    type: String,
    enum: [
      'reschedule',
      'cancellation',
      'restore',
      'substitute',
      'classroom_change',
      'teacher_change',
      'holiday',
      'emergency_closure',
      'makeup',
    ],
    required: true,
  },
  effective_date: { type: String, default: null },
  previous_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  updated_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  reason: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: ['pending', 'approved', 'applied', 'reverted'],
    default: 'applied',
  },
  created_by: { type: String, required: true },
  approved_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

scheduleExceptionSchema.index({ college_id: 1, created_at: -1 });
scheduleExceptionSchema.index({ college_id: 1, occurrence_id: 1 });

module.exports = mongoose.model('ScheduleException', scheduleExceptionSchema, 'schedule_exceptions');
