'use strict';

const mongoose = require('mongoose');

const SupportTicketSchema = new mongoose.Schema({
  student_email: { type: String, required: true, lowercase: true, trim: true, index: true },
  college_id: { type: String, index: true },
  category: {
    type: String,
    enum: [
      'account',
      'attendance',
      'qr_scanner',
      'timetable',
      'profile',
      'academic_assignment',
      'technical',
    ],
    default: 'technical',
    index: true,
  },
  subject: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  attachment_url: { type: String, default: null },
  attachment_name: { type: String, default: null },
  status: {
    type: String,
    enum: ['open', 'in_review', 'awaiting_student', 'resolved', 'closed'],
    default: 'open',
    index: true,
  },
  messages: [{
    sender_email: { type: String, required: true, lowercase: true },
    sender_role: { type: String, default: 'student' },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    created_at: { type: Date, default: Date.now },
  }],
  closed_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

SupportTicketSchema.index({ student_email: 1, created_at: -1 });
SupportTicketSchema.index({ college_id: 1, status: 1, created_at: -1 });

module.exports = mongoose.model('SupportTicket', SupportTicketSchema, 'support_tickets');
