const mongoose = require('mongoose');

const TimetableSchema = new mongoose.Schema({
  user_id: { type: String, required: true, index: true }, // e.g., 'CSE_6_A' (dept_sem_sec) or teacher email
  subject: { type: String, required: true },
  subject_code: { type: String, default: "" },
  day: { type: String, required: true }, // Monday, Tuesday, Wednesday, Thursday, Friday, Saturday
  time: { type: String, required: true }, // e.g., "09:00 AM - 10:30 AM"
  room: { type: String, default: "" },
  college_id: { type: String, default: "", index: true },
  teacher_email: { type: String, default: "", index: true },
  faculty_name: { type: String, default: "" },
  substitute_faculty: { type: String, default: "" },
  session_type: { type: String, enum: ['lecture', 'lab', 'practical', 'tutorial', 'special', 'exam'], default: 'lecture' },
  semester: { type: String, default: "" },
  is_cancelled: { type: Boolean, default: false },
  cancellation_reason: { type: String, default: "" },
  rescheduled_to: { type: String, default: "" },
  section_id: { type: String, default: "" },
  subject_id: { type: String, default: "" },
  subject_offering_id: { type: String, default: "" },
  timetable_version_id: { type: String, default: "" },
  rule_id: { type: String, default: "" },
  classroom_id: { type: String, default: "" },
  department_id: { type: String, default: "" },
  programme_id: { type: String, default: "" },
  term_id: { type: String, default: "" },
  campus_id: { type: String, default: "" },
  batch_group: { type: String, default: "" },
  start_time: { type: String, default: "" },
  end_time: { type: String, default: "" },
  duration_minutes: { type: Number, default: 60 },
  locked: { type: Boolean, default: false },
  academic_year: { type: String, default: "" },
  status: { type: String, enum: ['draft', 'published', 'superseded', 'archived'], default: 'published', index: true },
  version: { type: Number, default: 1 },
  published_at: { type: Date, default: null },
  published_by: { type: String, default: null },
  created_at: { type: Date, default: Date.now }
});

TimetableSchema.index({ college_id: 1, user_id: 1, day: 1 });
TimetableSchema.index(
  { college_id: 1, user_id: 1, day: 1, time: 1, academic_year: 1 },
  { unique: true, partialFilterExpression: { is_cancelled: false, status: { $in: ['draft', 'published'] } } }
);
TimetableSchema.index(
  { college_id: 1, room: 1, day: 1, time: 1, academic_year: 1 },
  { unique: true, partialFilterExpression: { is_cancelled: false, status: { $in: ['draft', 'published'] }, room: { $gt: '' } } }
);
TimetableSchema.index(
  { college_id: 1, teacher_email: 1, day: 1, time: 1, academic_year: 1 },
  { unique: true, partialFilterExpression: { is_cancelled: false, status: { $in: ['draft', 'published'] }, teacher_email: { $gt: '' } } }
);

module.exports = mongoose.model('Timetable', TimetableSchema, 'timetable');
