'use strict';

const mongoose = require('mongoose');

const availabilitySlotSchema = new mongoose.Schema({
  day: { type: String, required: true, trim: true },
  start_time: { type: String, required: true, trim: true },
  end_time: { type: String, required: true, trim: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null },
}, { _id: false });

const availabilityExceptionSchema = new mongoose.Schema({
  date: { type: String, required: true, trim: true },
  start_time: { type: String, default: '00:00' },
  end_time: { type: String, default: '23:59' },
  is_available: { type: Boolean, default: false },
  reason_code: { type: String, trim: true, default: 'scheduled_unavailability' },
}, { _id: false });

const facultyAvailabilitySchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  faculty_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  faculty_email: { type: String, required: true, lowercase: true, trim: true },
  working_days: { type: [String], default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] },
  available_slots: { type: [availabilitySlotSchema], default: [] },
  unavailable_slots: { type: [availabilitySlotSchema], default: [] },
  exceptions: { type: [availabilityExceptionSchema], default: [] },
  history: {
    type: [{
      updated_by: String,
      updated_at: { type: Date, default: Date.now },
      summary: String,
    }],
    default: [],
  },
  updated_by: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

facultyAvailabilitySchema.index({ college_id: 1, faculty_user_id: 1 }, { unique: true });

module.exports = mongoose.model('FacultyAvailability', facultyAvailabilitySchema, 'faculty_availability');
