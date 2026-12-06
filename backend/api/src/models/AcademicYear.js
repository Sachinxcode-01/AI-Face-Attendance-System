'use strict';

const mongoose = require('mongoose');

const academicYearSchema = new mongoose.Schema({
  college_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'College',
    required: true,
    index: true,
  },
  name: { type: String, required: true, trim: true }, // e.g., 2026-2027
  start_date: { type: Date, required: true },
  end_date: { type: Date, required: true },
  status: {
    type: String,
    enum: ['draft', 'scheduled', 'active', 'closed', 'archived'],
    default: 'draft',
    index: true,
  },
  scheduled_activation_date: { type: Date, default: null },
  activated_at: { type: Date, default: null },
  closed_at: { type: Date, default: null },
  archived_at: { type: Date, default: null },
  created_by: { type: String, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

academicYearSchema.index({ college_id: 1, name: 1 }, { unique: true });
academicYearSchema.index({ college_id: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });

module.exports = mongoose.model('AcademicYear', academicYearSchema, 'academic_years');
