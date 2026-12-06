'use strict';

const mongoose = require('mongoose');

const calendarEventSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  title: { type: String, required: true, trim: true },
  category: {
    type: String,
    enum: [
      'teaching_day', 'holiday', 'examination', 'semester_opening',
      'semester_closure', 'institutional_event', 'special_session',
      'non_teaching_day', 'timetable_exception',
    ],
    default: 'institutional_event',
    index: true,
  },
  description: { type: String, default: '' },
  start_date: { type: Date, required: true, index: true },
  end_date: { type: Date, required: true },
  timezone: { type: String, default: 'Asia/Kolkata' },
  is_recurring: { type: Boolean, default: false },
  recurrence_rule: { type: String, default: null },
  affects_attendance: { type: Boolean, default: false },
  status: {
    type: String,
    enum: ['draft', 'published', 'cancelled', 'archived'],
    default: 'draft',
    index: true,
  },
  published_at: { type: Date, default: null },
  published_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

calendarEventSchema.index({ college_id: 1, start_date: 1, status: 1 });

module.exports = mongoose.model('AcademicCalendarEvent', calendarEventSchema, 'academic_calendar_events');
