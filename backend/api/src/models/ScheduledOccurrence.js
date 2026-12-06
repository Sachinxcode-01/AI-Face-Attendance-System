'use strict';

const mongoose = require('mongoose');

const scheduledOccurrenceSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  timetable_version_id: { type: mongoose.Schema.Types.ObjectId, ref: 'TimetableVersion', required: true },
  rule_id: { type: mongoose.Schema.Types.ObjectId, ref: 'RecurringScheduleRule', default: null },
  occurrence_key: { type: String, required: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  subject_offering_id: { type: mongoose.Schema.Types.ObjectId, ref: 'SubjectOffering', default: null },
  classroom_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Classroom', default: null },
  faculty_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  user_id: { type: String, required: true, trim: true, uppercase: true },
  batch_group: { type: String, trim: true, default: '' },
  subject: { type: String, required: true, trim: true },
  subject_code: { type: String, trim: true, uppercase: true, default: '' },
  teacher_email: { type: String, lowercase: true, trim: true, default: '' },
  co_faculty_emails: { type: [String], default: [] },
  substitute_faculty_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  substitute_faculty: { type: String, lowercase: true, trim: true, default: '' },
  room: { type: String, trim: true, uppercase: true, default: '' },
  session_type: {
    type: String,
    enum: ['lecture', 'lab', 'practical', 'tutorial', 'special', 'exam'],
    default: 'lecture',
  },
  date: { type: String, required: true, trim: true }, // YYYY-MM-DD (UTC)
  day: { type: String, required: true, trim: true },
  start_time: { type: String, required: true, trim: true },
  end_time: { type: String, required: true, trim: true },
  time: { type: String, required: true, trim: true },
  duration_minutes: { type: Number, default: 60, min: 5, max: 480 },
  locked: { type: Boolean, default: false },
  is_makeup: { type: Boolean, default: false },
  original_cancelled_occurrence_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduledOccurrence', default: null },
  linked_session_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', default: null },
  rescheduled_from: { type: String, default: null },
  cancellation_reason: { type: String, default: '' },
  status: {
    type: String,
    enum: ['draft', 'scheduled', 'published', 'rescheduled', 'cancelled', 'completed', 'holiday_skipped', 'archived'],
    default: 'published',
  },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

scheduledOccurrenceSchema.index({ college_id: 1, date: 1, status: 1 });
scheduledOccurrenceSchema.index({ college_id: 1, timetable_version_id: 1, date: 1 });
scheduledOccurrenceSchema.index({ college_id: 1, occurrence_key: 1 }, { unique: true });
scheduledOccurrenceSchema.index(
  { college_id: 1, room: 1, date: 1, start_time: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['published', 'scheduled', 'rescheduled'] },
      room: { $gt: '' },
    },
  }
);
scheduledOccurrenceSchema.index(
  { college_id: 1, teacher_email: 1, date: 1, start_time: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['published', 'scheduled', 'rescheduled'] },
      teacher_email: { $gt: '' },
    },
  }
);

module.exports = mongoose.model('ScheduledOccurrence', scheduledOccurrenceSchema, 'scheduled_occurrences');
