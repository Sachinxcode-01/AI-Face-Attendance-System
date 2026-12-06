'use strict';

const mongoose = require('mongoose');

const studentAdmissionSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  student_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  admission_number: { type: String, trim: true, uppercase: true, default: null },
  registration_number: { type: String, trim: true, uppercase: true, default: null },
  admission_date: { type: Date, default: Date.now },
  admission_academic_year: { type: String, trim: true, default: '' },
  entry_semester: { type: Number, default: 1, min: 1, max: 12 },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  curriculum_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Curriculum', default: null },
  cohort_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicCohort', default: null },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  admission_category: { type: String, trim: true, default: 'regular' },
  status: {
    type: String,
    enum: ['draft', 'pending_verification', 'pending_approval', 'approved', 'rejected', 'cancelled', 'archived'],
    default: 'draft',
    index: true,
  },
  eligibility_verified: { type: Boolean, default: false },
  eligibility_notes: { type: String, default: '' },
  approved_by: { type: String, default: null },
  approved_at: { type: Date, default: null },
  rejection_reason: { type: String, default: null },
  invitation_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Invitation', default: null },
  archived_at: { type: Date, default: null },
  archived_by: { type: String, default: null },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

studentAdmissionSchema.index(
  { college_id: 1, admission_number: 1 },
  { unique: true, partialFilterExpression: { admission_number: { $type: 'string', $gt: '' } } }
);
studentAdmissionSchema.index({ college_id: 1, student_user_id: 1, status: 1 });

module.exports = mongoose.model('StudentAdmission', studentAdmissionSchema, 'student_admissions');
