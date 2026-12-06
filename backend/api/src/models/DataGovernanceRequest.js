'use strict';

const mongoose = require('mongoose');

const dataGovernanceRequestSchema = new mongoose.Schema({
  college_id: { type: String, required: true, index: true },
  request_type: {
    type: String,
    required: true,
    enum: ['data_export', 'account_deletion', 'biometric_erasure', 'record_archival', 'record_restore'],
    index: true,
  },
  target_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  target_role: { type: String, default: 'student' },
  requested_by: { type: String, required: true, lowercase: true, trim: true },
  reason: { type: String, default: '' },
  status: {
    type: String,
    enum: ['pending', 'processing', 'approved', 'rejected', 'completed', 'failed'],
    default: 'pending',
    index: true,
  },
  dependency_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  reviewed_by: { type: String, default: null },
  review_notes: { type: String, default: '' },
  reviewed_at: { type: Date, default: null },
  completed_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

dataGovernanceRequestSchema.index({ college_id: 1, status: 1, created_at: -1 });

module.exports = mongoose.model('DataGovernanceRequest', dataGovernanceRequestSchema, 'data_governance_requests');
