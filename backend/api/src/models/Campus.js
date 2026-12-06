'use strict';

const mongoose = require('mongoose');

const campusSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, uppercase: true, trim: true },
  address: { type: String, default: '' },
  contact_email: { type: String, default: '' },
  contact_phone: { type: String, default: '' },
  coordinator_email: { type: String, default: null },
  timezone: { type: String, default: 'Asia/Kolkata' },
  facilities: { type: [String], default: [] },
  status: {
    type: String,
    enum: ['active', 'inactive', 'archived'],
    default: 'active',
    index: true,
  },
  archived_at: { type: Date, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

campusSchema.index({ college_id: 1, code: 1 }, { unique: true });
campusSchema.index({ college_id: 1, status: 1 });

module.exports = mongoose.model('Campus', campusSchema, 'campuses');
