'use strict';

const mongoose = require('mongoose');

const facultyTransferSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  faculty_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  faculty_email: { type: String, required: true, lowercase: true, trim: true },
  from_department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  to_department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  from_campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  to_campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
  effective_date: { type: Date, required: true, default: Date.now },
  impact_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  reason: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: ['pending', 'approved', 'scheduled', 'executed', 'rejected', 'cancelled'],
    default: 'pending',
    index: true,
  },
  requested_by: { type: String, required: true },
  approved_by: { type: String, default: null },
  executed_by: { type: String, default: null },
  executed_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

facultyTransferSchema.index({ college_id: 1, faculty_user_id: 1, created_at: -1 });

module.exports = mongoose.model('FacultyTransfer', facultyTransferSchema, 'faculty_transfers');
