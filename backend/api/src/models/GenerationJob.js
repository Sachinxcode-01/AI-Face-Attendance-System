'use strict';

const mongoose = require('mongoose');

const generationJobSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  name: { type: String, default: 'Automated Timetable Run' },
  scope: { type: mongoose.Schema.Types.Mixed, default: {} },
  constraint_id: { type: mongoose.Schema.Types.ObjectId, ref: 'SchedulingConstraint', default: null },
  status: {
    type: String,
    enum: ['queued', 'validating', 'generating', 'evaluating', 'completed', 'failed', 'cancelled', 'timed_out', 'infeasible', 'partial_result'],
    default: 'queued',
  },
  progress_pct: { type: Number, default: 0, min: 0, max: 100 },
  max_duration_ms: { type: Number, default: 8000, min: 500, max: 30000 },
  diagnostics: { type: mongoose.Schema.Types.Mixed, default: { shortages: [], warnings: [], notes: [] } },
  candidates: { type: [mongoose.Schema.Types.Mixed], default: [] },
  selected_candidate_index: { type: Number, default: null },
  saved_draft_version_id: { type: mongoose.Schema.Types.ObjectId, ref: 'TimetableVersion', default: null },
  execution_ms: { type: Number, default: 0 },
  created_by: { type: String, required: true },
  started_at: { type: Date, default: null },
  finished_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

generationJobSchema.index({ college_id: 1, created_at: -1 });
generationJobSchema.index({ college_id: 1, status: 1 });

module.exports = mongoose.model('GenerationJob', generationJobSchema, 'scheduling_generation_jobs');
