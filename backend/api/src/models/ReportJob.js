'use strict';

const mongoose = require('mongoose');

const reportJobSchema = new mongoose.Schema({
  college_id: { type: String, required: true, index: true },
  requested_by: { type: String, required: true, lowercase: true, trim: true, index: true },
  category: {
    type: String,
    required: true,
    enum: [
      'student_attendance',
      'subject_attendance',
      'teacher_activity',
      'department_attendance',
      'course_attendance',
      'section_attendance',
      'semester_attendance',
      'attendance_shortage',
      'approved_leave',
      'attendance_disputes',
      'academic_enrolment',
      'device_activity',
      'security_incidents',
      'audit_records',
    ],
  },
  format: {
    type: String,
    enum: ['json', 'csv', 'excel', 'html'],
    default: 'csv',
  },
  filters: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed', 'cancelled'],
    default: 'pending',
    index: true,
  },
  record_count: { type: Number, default: 0 },
  headers: { type: [String], default: [] },
  rows: { type: mongoose.Schema.Types.Mixed, default: [] },
  summary: { type: mongoose.Schema.Types.Mixed, default: {} },
  error_message: { type: String, default: null },
  completed_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

reportJobSchema.index({ college_id: 1, created_at: -1 });

module.exports = mongoose.model('ReportJob', reportJobSchema, 'report_jobs');
