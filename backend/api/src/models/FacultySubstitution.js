'use strict';

const mongoose = require('mongoose');

const facultySubstitutionSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  original_faculty_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  original_faculty_email: { type: String, required: true, lowercase: true, trim: true },
  substitute_faculty_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  substitute_faculty_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  subject_offering_id: { type: mongoose.Schema.Types.ObjectId, ref: 'SubjectOffering', default: null },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  timetable_slot_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Timetable', default: null },
  session_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', default: null },
  subject_name: { type: String, required: true, trim: true },
  section_name: { type: String, trim: true, default: '' },
  substitute_date: { type: Date, required: true, index: true },
  start_time: { type: String, default: '09:00' },
  end_time: { type: String, default: '10:00' },
  duration_minutes: { type: Number, default: 60, min: 15, max: 360 },
  reason: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: ['pending', 'approved', 'scheduled', 'active', 'completed', 'rejected', 'cancelled', 'expired'],
    default: 'pending',
    index: true,
  },
  requested_by: { type: String, required: true },
  approved_by: { type: String, default: null },
  approved_at: { type: Date, default: null },
  cancelled_by: { type: String, default: null },
  cancellation_reason: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

facultySubstitutionSchema.index({ college_id: 1, substitute_faculty_id: 1, substitute_date: 1, status: 1 });

module.exports = mongoose.model('FacultySubstitution', facultySubstitutionSchema, 'faculty_substitutions');
