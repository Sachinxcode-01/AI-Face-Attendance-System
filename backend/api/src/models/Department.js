const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema({
  college_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'College',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  code: {
    type: String,
    required: true,
    uppercase: true,
    trim: true
  },
  hod_email: {
    type: String,
    default: null
  },
  description: {
    type: String,
    default: ''
  },
  campus: {
    type: String,
    default: 'Main Campus'
  },
  campus_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Campus',
    default: null,
    index: true
  },
  effective_date: {
    type: Date,
    default: Date.now
  },
  version: {
    type: Number,
    default: 1
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'archived'],
    default: 'active',
    index: true
  },
  archived_at: {
    type: Date,
    default: null
  },
  academic_config: {
    min_attendance_percentage: { type: Number, default: null }
  }
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
});

departmentSchema.index({ college_id: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('Department', departmentSchema);
