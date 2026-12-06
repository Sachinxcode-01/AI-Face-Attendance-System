'use strict';

const mongoose = require('mongoose');

const facultyDepartmentAssignmentSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  faculty_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  faculty_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  is_primary: { type: Boolean, default: false },
  role_type: {
    type: String,
    enum: ['member', 'hod', 'acting_hod'],
    default: 'member',
    index: true,
  },
  effective_from: { type: Date, default: Date.now },
  effective_to: { type: Date, default: null },
  status: {
    type: String,
    enum: ['scheduled', 'active', 'revoked', 'transferred', 'ended', 'archived'],
    default: 'active',
    index: true,
  },
  reason: { type: String, default: '' },
  approved_by: { type: String, default: null },
  created_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

facultyDepartmentAssignmentSchema.index(
  { college_id: 1, faculty_user_id: 1, department_id: 1, role_type: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['active', 'scheduled'] } } }
);
facultyDepartmentAssignmentSchema.index({ college_id: 1, department_id: 1, status: 1 });

module.exports = mongoose.model('FacultyDepartmentAssignment', facultyDepartmentAssignmentSchema, 'faculty_department_assignments');
