const { z } = require('zod');

const forgotPasswordSchema = z.object({
  email: z.preprocess(
    (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
    z
      .string({ required_error: 'Email is required' })
      .email('Invalid email format')
      .max(254, 'Email is too long')
  ),
});

module.exports = {
  forgotPasswordSchema,
};
