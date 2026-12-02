const mongoose = require('mongoose');

const OtpSchema = new mongoose.Schema({
  email: { type: String, required: true, index: true },
  otp: { type: String, required: true },
  expiry: { type: Date, required: true },
  role: { type: String, required: true },
  type: { type: String, default: 'login', index: true },
  attempts: { type: Number, default: 0 },
  resendCount: { type: Number, default: 0 },
  lastSentAt: { type: Date, default: Date.now },
  keyVersion: { type: String, default: 'v1' },
  revokedAt: { type: Date, default: null },
  deliveryStatus: { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
});

OtpSchema.index({ email: 1, type: 1 }, { unique: true });
OtpSchema.index({ expiry: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Otp', OtpSchema, 'login_otps');
