'use strict';

const { z } = require('zod');

const resetPasswordSchema = z
  .object({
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
    new_password: z
      .string({ required_error: 'New password is required' })
      .min(8, 'Password must be at least 8 characters long.')
      .max(128, 'Password must be at most 128 characters long.'),
    confirm_password: z.string().optional(),
  })
  .refine(
    (data) =>
      data.confirm_password === undefined ||
      data.new_password === data.confirm_password,
    {
      message: 'Passwords do not match.',
      path: ['confirm_password'],
    }
  );

module.exports = {
  resetPasswordSchema,
};
