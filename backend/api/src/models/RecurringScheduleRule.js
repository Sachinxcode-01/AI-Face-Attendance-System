'use strict';

const mongoose = require('mongoose');

const recurringScheduleRuleSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  timetable_version_id: { type: mongoose.Schema.Types.ObjectId, ref: 'TimetableVersion', required: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  subject_offering_id: { type: mongoose.Schema.Types.ObjectId, ref: 'SubjectOffering', default: null },
  slot_id: { type: mongoose.Schema.Types.ObjectId, ref: 'TimeSlot', default: null },
  classroom_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Classroom', default: null },
  faculty_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  user_id: { type: String, required: true, trim: true, uppercase: true }, // Canonical class/section key e.g. CSE_3_A
  batch_group: { type: String, trim: true, default: '' },
  subject: { type: String, required: true, trim: true },
  subject_code: { type: String, trim: true, uppercase: true, default: '' },
  teacher_email: { type: String, lowercase: true, trim: true, default: '' },
  co_faculty_emails: { type: [String], default: [] },
  faculty_name: { type: String, trim: true, default: '' },
  room: { type: String, trim: true, uppercase: true, default: '' },
  session_type: {
    type: String,
    enum: ['lecture', 'lab', 'practical', 'tutorial', 'special', 'exam'],
    default: 'lecture',
  },
  academic_year: { type: String, trim: true, default: '' },
  semester: { type: String, trim: true, default: '' },
  pattern: {
    type: String,
    enum: ['daily', 'weekly', 'alternate_weeks', 'custom_weekdays', 'single_date'],
    default: 'weekly',
  },
  days_of_week: { type: [String], default: ['Monday'] },
  start_time: { type: String, required: true, trim: true },
  end_time: { type: String, required: true, trim: true },
  duration_minutes: { type: Number, default: 60, min: 15, max: 480 },
  effective_start_date: { type: Date, default: null },
  effective_end_date: { type: Date, default: null },
  locked: { type: Boolean, default: false },
  lock_flags: {
    faculty: { type: Boolean, default: false },
    classroom: { type: Boolean, default: false },
    time_slot: { type: Boolean, default: false },
  },
  is_makeup: { type: Boolean, default: false },
  original_occurrence_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduledOccurrence', default: null },
  status: {
    type: String,
    enum: ['draft', 'active', 'paused', 'cancelled', 'archived'],
    default: 'draft',
  },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

recurringScheduleRuleSchema.index({ college_id: 1, timetable_version_id: 1, status: 1 });
recurringScheduleRuleSchema.index({ college_id: 1, teacher_email: 1, status: 1 });
recurringScheduleRuleSchema.index({ college_id: 1, room: 1, status: 1 });

module.exports = mongoose.model('RecurringScheduleRule', recurringScheduleRuleSchema, 'recurring_schedule_rules');
