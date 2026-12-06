'use strict';

const mongoose = require('mongoose');

const RESPONSIBILITIES = [
  'primary_lecturer',
  'co_teacher',
  'lab_instructor',
  'teaching_assistant',
  'substitute',
  'visiting_faculty',
  'academic_coordinator',
  'class_coordinator',
  'assistant_coordinator',
];

const facultyTeachingAssignmentSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  faculty_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  faculty_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null, index: true },
  subject_offering_id: { type: mongoose.Schema.Types.ObjectId, ref: 'SubjectOffering', default: null, index: true },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null, index: true },
  term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null, index: true },
  academic_year: { type: String, trim: true, default: '' },
  subject_name: { type: String, trim: true, default: '' },
  subject_code: { type: String, trim: true, uppercase: true, default: '' },
  section_name: { type: String, trim: true, default: '' },
  lab_group: { type: String, trim: true, default: '' },
  responsibility: {
    type: String,
    enum: RESPONSIBILITIES,
    default: 'primary_lecturer',
    index: true,
  },
  assignment_type: {
    type: String,
    enum: ['regular', 'temporary', 'replacement', 'coordinator'],
    default: 'regular',
  },
  theory_hours: { type: Number, default: 0, min: 0 },
  practical_hours: { type: Number, default: 0, min: 0 },
  weekly_hours: { type: Number, default: 0, min: 0 },
  effective_start_date: { type: Date, default: Date.now, index: true },
  effective_end_date: { type: Date, default: null, index: true },
  previous_assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'FacultyTeachingAssignment', default: null },
  replaced_faculty_email: { type: String, default: null },
  status: {
    type: String,
    enum: ['draft', 'pending_approval', 'scheduled', 'active', 'temporarily_suspended', 'revoked', 'replaced', 'completed', 'archived'],
    default: 'active',
    index: true,
  },
  reason: { type: String, default: '' },
  revocation_reason: { type: String, default: null },
  approved_by: { type: String, default: null },
  approved_at: { type: Date, default: null },
  archived_at: { type: Date, default: null },
  archived_by: { type: String, default: null },
  pre_archive_status: { type: String, default: null },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

facultyTeachingAssignmentSchema.index({ college_id: 1, faculty_user_id: 1, status: 1 });
facultyTeachingAssignmentSchema.index({ college_id: 1, subject_offering_id: 1, status: 1 });

module.exports = mongoose.model('FacultyTeachingAssignment', facultyTeachingAssignmentSchema, 'faculty_teaching_assignments');
