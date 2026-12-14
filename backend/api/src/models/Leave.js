const mongoose = require('mongoose');

const LeaveSchema = new mongoose.Schema({
  user_id: { type: String, required: true, index: true },
  college_id: { type: String, index: true },
  reason: { type: String, required: true },
  category: { type: String, default: 'Academic' }, // Medical, Personal, Emergency, Academic, Sports, Institutional Activity, Other
  start_date: { type: String, required: true },
  end_date: { type: String, required: true },
  duration_days: { type: Number, default: 1 },
  status: { type: String, default: "Pending", index: true }, // Draft, Pending, Under Review, Clarification, Approved, Rejected, Withdrawn, Cancelled
  approval_stage: { type: String, enum: ['teacher', 'hod', 'admin', 'completed'], default: 'teacher' },
  teacher_approved_by: { type: String, default: null },
  teacher_approved_at: { type: Date, default: null },
  department: { type: String, default: null },
  section: { type: String, default: null },
  semester: { type: String, default: null },
  synced_attendance_count: { type: Number, default: 0 },
  document_url: { type: String },
  document_name: { type: String },
  remarks: { type: String },
  reviewed_by: { type: String },
  reviewed_at: { type: Date },
  status_history: [{
    status: { type: String },
    actor: { type: String },
    note: { type: String },
    timestamp: { type: Date, default: Date.now }
  }],
  seed_id: { type: String, sparse: true, index: true },
  updated_at: { type: Date, default: Date.now },
  created_at: { type: Date, default: Date.now }
});

LeaveSchema.index({ status: 1, user_id: 1 });
LeaveSchema.index({ user_id: 1, created_at: -1 });

module.exports = mongoose.model('Leave', LeaveSchema, 'leaves');
