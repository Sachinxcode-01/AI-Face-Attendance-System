'use strict';

const mongoose = require('mongoose');

const featureFlagSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    index: true,
  },
  description: { type: String, default: '' },
  enabled_globally: { type: Boolean, default: false },
  rollout_stage: {
    type: String,
    enum: ['disabled', 'beta', 'ga'],
    default: 'disabled',
  },
  allowed_college_codes: { type: [String], default: [] },
  blocked_college_codes: { type: [String], default: [] },
  updated_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

module.exports = mongoose.model('FeatureFlag', featureFlagSchema);
