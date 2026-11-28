'use strict';

const { z } = require('zod');

const qrCheckInSchema = z.object({
  session_id: z.string().trim().min(1, 'Session ID is required'),
  qr_code: z.string().trim().min(1, 'QR code is required'),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  student_email: z.string().email().optional(),
});

const forecastSimulateSchema = z.object({
  target: z.number().min(0).max(100).optional(),
  attend_upcoming: z.number().int().min(0).max(500).default(0),
  miss_upcoming: z.number().int().min(0).max(500).default(0),
  subject: z.string().trim().max(120).optional(),
});

const disputeCreateSchema = z.object({
  session_id: z.string().trim().min(1),
  reason: z.string().trim().min(5).max(1000),
  reason_category: z.string().trim().optional(),
  requested_status: z.enum(['Present', 'Excused', 'Late']).optional(),
  subject: z.string().trim().max(120).optional(),
  attendance_id: z.string().trim().optional(),
});

module.exports = {
  qrCheckInSchema,
  forecastSimulateSchema,
  disputeCreateSchema,
};

