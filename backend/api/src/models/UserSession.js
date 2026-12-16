const mongoose = require('mongoose');

const UserSessionSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  college_id: { type: String, index: true },
  workspace_id: { type: String, index: true },
  active_role: { type: String, index: true },
  membership_id: { type: String },
  workspace_pending: { type: Boolean, default: false },
  mfa_verified: { type: Boolean, default: false },
  mfa_verified_at: { type: Date, default: null },
  auth_assurance: { type: String, default: 'password' },
  device: { type: String, required: true },
  ip: { type: String, required: true },
  location: { type: String, default: "Unknown Location" },
  tokenHash: { type: String, required: true, unique: true, index: true },
  refreshTokenHash: { type: String, index: true },
  refreshTokenFamily: { type: String, index: true },
  revokedRefreshTokenHashes: [{ type: String }],
  auth_method: { type: String, default: 'password' },
  remember_me: { type: Boolean, default: false },
  handoff_used: { type: Boolean, default: false },
  expiry: { type: Date, required: true },
  lastActive: { type: Date, default: Date.now },
  created_at: { type: Date, default: Date.now }
});

UserSessionSchema.index({ expiry: 1 }, { expireAfterSeconds: 0 });
UserSessionSchema.index({ userId: 1, expiry: -1 });

module.exports = mongoose.model('UserSession', UserSessionSchema, 'user_sessions');
