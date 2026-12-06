const mongoose = require('mongoose');

const HolidaySchema = new mongoose.Schema({
  title: { type: String, required: true },
  date: { type: Date, required: true, index: true }, // Date of holiday
  college_id: { type: String, default: null, index: true },
  campus_id: { type: String, default: null },
  department_id: { type: String, default: null },
  type: { type: String, default: 'institutional' },
  description: { type: String, default: "" },
  is_recurring: { type: Boolean, default: false },
  affects_attendance: { type: Boolean, default: true },
  status: { type: String, enum: ['draft', 'published', 'cancelled', 'archived'], default: 'published', index: true },
  version: { type: Number, default: 1 },
  created_at: { type: Date, default: Date.now }
});

HolidaySchema.index({ college_id: 1, date: 1 });

module.exports = mongoose.model('Holiday', HolidaySchema, 'holidays');
