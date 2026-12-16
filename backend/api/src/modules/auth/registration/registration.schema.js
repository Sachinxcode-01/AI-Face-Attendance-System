'use strict';

const { z } = require('zod');

const FORBIDDEN_PRIVILEGED_FIELDS = [
  'account_status',
  'email_verified',
  'permissions_override',
  'mfa',
  'institutions',
  'is_active',
  'subscription',
  'oauth_providers',
  'failedLoginAttempts',
  'lockoutUntil',
];

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address').max(254, 'Email is too long'),
  full_name: z.string().trim().min(1, 'Full name is required').max(120, 'Full name is too long'),
  role: z.enum(['student', 'teacher', 'parent', 'admin', 'hod', 'principal', 'management', 'super_admin'], {
    errorMap: () => ({ message: 'Invalid role specified' }),
  }).optional().default('student'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128, 'Password must be at most 128 characters'),
  confirm_password: z.string().max(128).optional(),
  invitation_code: z.string().trim().max(256).optional(),
  college_id: z.string().trim().max(120).optional(),
  department: z.string().trim().max(120).optional(),
  terms_accepted: z.boolean().optional(),
  privacy_acknowledged: z.boolean().optional(),
}).strict().or(
  z.object({
    email: z.string().trim().toLowerCase().email('Invalid email address').max(254),
    full_name: z.string().trim().min(1, 'Full name is required').max(120),
    role: z.enum(['student', 'teacher', 'parent', 'admin', 'hod', 'principal', 'management', 'super_admin']).optional().default('student'),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    confirm_password: z.string().max(128).optional(),
    invitation_code: z.string().trim().max(256).optional(),
    college_id: z.string().trim().max(120).optional(),
    department: z.string().trim().max(120).optional(),
    terms_accepted: z.boolean().optional(),
    privacy_acknowledged: z.boolean().optional(),
  }).passthrough()
).superRefine((data, ctx) => {
  for (const field of FORBIDDEN_PRIVILEGED_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(data, field) && data[field] !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `Field '${field}' cannot be set during registration.`,
      });
    }
  }
  if (data.confirm_password !== undefined && data.confirm_password !== data.password) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['confirm_password'],
      message: 'Passwords do not match.',
    });
  }
});

module.exports = {
  FORBIDDEN_PRIVILEGED_FIELDS,
  registerSchema,
};
