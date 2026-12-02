'use strict';

const { z } = require('zod');

const verificationSendSchema = z.object({
  email: z.preprocess(
    (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
    z
      .string({ required_error: 'Email is required' })
      .email('Invalid email address')
      .max(254, 'Email is too long')
  ),
});

const verificationVerifySchema = z.object({
  email: z.preprocess(
    (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
    z
      .string({ required_error: 'Email is required' })
      .email('Invalid email address')
      .max(254, 'Email is too long')
  ),
  otp: z.preprocess(
    (val) => (typeof val === 'string' ? val.trim() : val),
    z
      .string({ required_error: 'OTP is required' })
      .regex(/^\d{6}$/, 'OTP must be a 6-digit code')
  ),
});

module.exports = {
  verificationSendSchema,
  verificationVerifySchema,
};
