'use strict';

const mongoose = require('mongoose');

const DraftEntrySchema = new mongoose.Schema({
  student_email: { type: String, required: true },
  status: { type: String, required: true },
  reason: { type: String, default: '' },
  previous_status: { type: String, default: '' },
}, { _id: false });

const AttendanceDraftSchema = new mongoose.Schema({
  college_id: { type: String, required: true, index: true },
  session_id: { type: String, required: true, index: true },
  subject: { type: String },
  section: { type: String },
  status: { type: String, enum: ['draft', 'published', 'discarded'], default: 'draft', index: true },
  entries: { type: [DraftEntrySchema], default: [] },
  batch_reason: { type: String, default: '' },
  saved_by: { type: String, required: true },
  published_by: { type: String, default: null },
  published_at: { type: Date, default: null },
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date, default: Date.now },
});

AttendanceDraftSchema.index({ college_id: 1, session_id: 1, status: 1 });

module.exports = mongoose.model('AttendanceDraft', AttendanceDraftSchema, 'attendance_drafts');
