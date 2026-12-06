'use strict';

const mongoose = require('mongoose');

const classroomSchema = new mongoose.Schema({
  college_id: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  campus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Campus', default: null, index: true },
  name: { type: String, required: true, trim: true },
  room_number: { type: String, required: true, uppercase: true, trim: true },
  building: { type: String, default: 'Main Block', trim: true },
  category: {
    type: String,
    enum: ['classroom', 'laboratory', 'tutorial_room', 'seminar_hall', 'auditorium'],
    default: 'classroom',
  },
  capacity: { type: Number, default: 60, min: 1 },
  equipment: { type: [String], default: [] },
  accessible: { type: Boolean, default: true },
  availability: {
    type: String,
    enum: ['available', 'under_maintenance', 'inactive', 'archived'],
    default: 'available',
    index: true,
  },
  archived_at: { type: Date, default: null },
  version: { type: Number, default: 1 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

classroomSchema.index({ college_id: 1, room_number: 1 }, { unique: true });

module.exports = mongoose.model('Classroom', classroomSchema, 'classrooms');
