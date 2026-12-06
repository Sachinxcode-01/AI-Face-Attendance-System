const mongoose = require('mongoose');

const sectionSchema = new mongoose.Schema({
  course_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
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
    uppercase: true,
    trim: true,
    default: ''
  },
  semester: {
    type: Number,
    required: true
  },
  academic_year: {
    type: String,
    required: true
  },
  campus_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Campus',
    default: null
  },
  classroom_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Classroom',
    default: null
  },
  cohort_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AcademicCohort',
    default: null
  },
  term_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AcademicTerm',
    default: null
  },
  coordinator_email: {
    type: String,
    default: null
  },
  classroom: {
    type: String,
    default: ''
  },
  capacity: {
    type: Number,
    default: 60
  },
  enrolled_count: {
    type: Number,
    default: 0,
    min: 0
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
  },
  version: {
    type: Number,
    default: 1
  }
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
});

sectionSchema.index({ course_id: 1, name: 1, semester: 1, academic_year: 1 }, { unique: true });

module.exports = mongoose.model('Section', sectionSchema);
