const mongoose = require('mongoose');

const AttendanceEditHistorySchema = new mongoose.Schema({
  previous_status: { type: String },
  updated_status: { type: String, required: true },
  actor_email: { type: String, required: true },
  reason: { type: String },
  source: { type: String },
  is_override: { type: Boolean, default: false },
  timestamp: { type: Date, default: Date.now },
}, { _id: false });

const AttendanceSchema = new mongoose.Schema({
  student_email: { type: String, required: true },
  session_id: { type: String, required: true, index: true },
  college_id: { type: String, index: true },
  campus_id: { type: String },
  department: { type: String, index: true },
  department_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  programme_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  section: { type: String },
  section_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', default: null },
  subject_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  subject_offering_id: { type: mongoose.Schema.Types.ObjectId, ref: 'SubjectOffering', default: null },
  faculty_email: { type: String },
  academic_year: { type: String },
  academic_year_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', default: null },
  academic_term_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  timestamp: { type: Date, default: Date.now, index: -1 },
  status: { type: String, default: "Present" },
  verified_by: { type: String, default: "qr" }, // qr, face, manual, kiosk
  source: { type: String, default: "qr" }, // face, qr, manual, bulk, correction, import, kiosk
  confidence: { type: Number },
  lighting_quality: { type: String, default: "Good" }, // Good, Under-exposed, Over-exposed
  face_visibility: { type: String, default: "Excellent" }, // Excellent, Partially Obscured, Weak Angle
  subject: { type: String },
  semester: { type: String },
  receipt_id: { type: String, index: true },
  remarks: { type: String },
  reason: { type: String },
  previous_status: { type: String },
  marked_by: { type: String },
  is_finalised: { type: Boolean, default: false },
  finalised_at: { type: Date, default: null },
  finalised_by: { type: String, default: null },
  is_voided: { type: Boolean, default: false, index: true },
  voided_at: { type: Date, default: null },
  voided_by: { type: String, default: null },
  void_reason: { type: String, default: null },
  version: { type: Number, default: 1 },
  edit_history: { type: [AttendanceEditHistorySchema], default: [] },
  updated_at: { type: Date, default: Date.now }
});

AttendanceSchema.index({ student_email: 1, timestamp: -1 });
AttendanceSchema.index({ student_email: 1, session_id: 1 }, { unique: true });
// Analytics aggregations filter on status over a time window.
AttendanceSchema.index({ status: 1, timestamp: -1 });
// Live monitor tallies present/face per session.
AttendanceSchema.index({ session_id: 1, status: 1, verified_by: 1 });
AttendanceSchema.index({ college_id: 1, session_id: 1 });
AttendanceSchema.index({ college_id: 1, timestamp: -1 });
AttendanceSchema.index({ college_id: 1, subject: 1, is_voided: 1, timestamp: -1 });
AttendanceSchema.index({ college_id: 1, academic_year_id: 1, academic_term_id: 1 });

module.exports = mongoose.model('Attendance', AttendanceSchema, 'attendance');
