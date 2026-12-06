const mongoose = require('mongoose');

const BiometricProfileSchema = new mongoose.Schema({
  user_email: { 
    type: String, 
    required: true, 
    unique: true, 
    index: true,
    lowercase: true,
    trim: true 
  },
  user_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User',
    index: true 
  },
  // 512-dimensional normalized face embedding vector (ArcFace / InsightFace)
  embedding: { 
    type: [Number], 
    required: true 
  },
  vector_version: { 
    type: String, 
    default: 'arcface-insightface-512-v1' 
  },
  status: {
    type: String,
    enum: ['active', 'suspended', 'revoked'],
    default: 'active',
    index: true
  },
  quality_score: {
    type: Number,
    default: null
  },
  suspended_reason: {
    type: String,
    default: null
  },
  suspended_by: {
    type: String,
    default: null
  },
  suspended_at: {
    type: Date,
    default: null
  },
  consent_given: { 
    type: Boolean, 
    default: true 
  },
  consent_timestamp: { 
    type: Date, 
    default: Date.now 
  },
  updated_at: { 
    type: Date, 
    default: Date.now 
  }
});

module.exports = mongoose.model('BiometricProfile', BiometricProfileSchema, 'biometric_profiles');
