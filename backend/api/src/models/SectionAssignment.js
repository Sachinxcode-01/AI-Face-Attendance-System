'use strict';

const mongoose = require('mongoose');

const sectionAssignmentSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  enrolment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicEnrolment', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true, index: true },
  section_name: { type: String, trim: true, default: '' },
  roll_number: { type: String, trim: true, uppercase: true, default: null },
  effective_from: { type: Date, default: Date.now },
  effective_to: { type: Date, default: null },
  assignment_reason: { type: String, default: 'Initial allocation' },
  status: {
    type: String,
    enum: ['scheduled', 'active', 'ended', 'cancelled'],
    default: 'active',
    index: true,
  },
  assigned_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

sectionAssignmentSchema.index({ college_id: 1, section_id: 1, status: 1 });
sectionAssignmentSchema.index({ enrolment_id: 1, effective_from: -1 });

module.exports = mongoose.model('SectionAssignment', sectionAssignmentSchema, 'section_assignments');
