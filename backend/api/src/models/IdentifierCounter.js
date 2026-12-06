'use strict';

const mongoose = require('mongoose');

const identifierCounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  identifier_type: {
    type: String,
    enum: ['admission_number', 'registration_number', 'roll_number'],
    required: true,
  },
  seq: { type: Number, default: 0 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

const IdentifierCounter = mongoose.model('IdentifierCounter', identifierCounterSchema, 'identifier_counters');
module.exports = IdentifierCounter;
