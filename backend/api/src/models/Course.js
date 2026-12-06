const mongoose = require('mongoose');

const courseSchema = new mongoose.Schema({
  department_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  code: {
    type: String,
    required: true,
    uppercase: true,
    trim: true
  },
  credits: {
    type: Number,
    default: 3
  },
  duration_years: {
    type: Number,
    default: 4
  },
  total_semesters: {
    type: Number,
    default: 8
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'archived'],
    default: 'active',
    index: true
  },
  archived_at: {
    type: Date,
    default: null
  }
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
});

courseSchema.index({ department_id: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('Course', courseSchema);
