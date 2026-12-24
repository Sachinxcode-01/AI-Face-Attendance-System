const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, index: true },
  full_name: { type: String, required: true },
  role: {
    type: String,
    required: true,
    enum: ['student', 'teacher', 'parent', 'admin', 'super_admin', 'hod', 'principal', 'management', 'staff'],
    index: true
  },
  email_verified: { type: Boolean, default: false },
  college_id: { type: String, index: true },
  password: { type: String },
  failedLoginAttempts: { type: Number, default: 0 },
  lockoutUntil: { type: Date },
  loginProgressiveDelay: { type: Number, default: 0 },
  biometric_registered: { type: Boolean, default: false },
  setup_completed: { type: Boolean, default: false },
  linked_children: [{ email: String, full_name: String, student_id: String }],
  avatar_url: { type: String },
  profilePhotoUrl: { type: String },
  profilePhotoPublicId: { type: String },
  phone: { type: String },
  dob: { type: String },
  college: { type: String },
  department: { type: String },
  semester: { type: String },
  student_id: { type: String },
  usn: { type: String },
  course: { type: String },
  section: { type: String },
  roll_number: { type: String },
  parent_details: { type: String },
  children: { type: [String], default: [] }, // student emails linked to a parent account
  language_preference: { type: String, default: 'English' },
  theme_preference: { type: String, default: 'dark' },
  workspace_preferences: {
    reduced_motion: { type: Boolean, default: false },
    default_academic_view: { type: String, default: 'dashboard' },
    timetable_view: { type: String, default: 'day' },
    preferred_report_format: { type: String, default: 'csv' },
    compact_density: { type: Boolean, default: false },
  },
  academic_year: { type: String },
  notification_preferences: {
    email: { type: Boolean, default: true },
    push: { type: Boolean, default: true },
    in_app: { type: Boolean, default: true },
    shortage_alerts: { type: Boolean, default: true },
    reminder_minutes_before: { type: Number, default: 15 },
    quiet_hours: {
      enabled: { type: Boolean, default: false },
      start: { type: String, default: '22:00' },
      end: { type: String, default: '07:00' }
    }
  },
  privacy_preferences: {
    biometric_consent: { type: Boolean, default: false },
    consent_updated_at: { type: Date },
    data_retention_ack: { type: Boolean, default: false },
    deletion_requested_at: { type: Date },
    deletion_reason: { type: String }
  },
  legal_consent: {
    terms_version: { type: String },
    privacy_version: { type: String },
    accepted_at: { type: Date }
  },
  employee_id: { type: String },
  designation: { type: String },
  specialization: { type: String },
  qualification: { type: String },
  experience: { type: String },
  gender: { type: String },
  address: { type: String },
  account_status: {
    type: String,
    enum: ['active', 'suspended', 'archived', 'pending', 'invited', 'inactive', 'revoked'],
    default: 'active',
    index: true
  },
  assigned_subjects: { type: [String], default: [] },
  assigned_sections: { type: [String], default: [] },
  permissions_override: { type: [String], default: [] },
  custom_role: { type: String, default: null },
  campus: { type: String, default: 'Main Campus' },
  campus_scope: { type: String, default: null },
  department_scope: { type: String, default: null },
  admission_date: { type: Date, default: null },
  invited_at: { type: Date, default: null },
  invited_by: { type: String, default: null },
  suspended_reason: { type: String, default: null },
  archived_at: { type: Date, default: null },
  archived_by: { type: String, default: null },
  permissions_changed_at: { type: Date, default: null },
  version: { type: Number, default: 1 },
  oauth_providers: [{
    provider: { type: String, enum: ['google', 'github', 'linkedin'] },
    provider_user_id: { type: String },
    email: { type: String },
    linked_at: { type: Date, default: Date.now }
  }],
  mfa: {
    enabled: { type: Boolean, default: false },
    totp_secret_encrypted: { type: String },
    recovery_code_hashes: { type: [String], default: [] },
    enrolled_at: { type: Date }
  },
  institutions: [{
    college_id: { type: String },
    college_name: { type: String },
    role: { type: String },
    roles: { type: [String], default: [] },
    custom_role: { type: String, default: null },
    permissions_override: { type: [String], default: [] },
    department_scope: { type: String, default: null },
    campus_scope: { type: String, default: null },
    department: { type: String },
    course: { type: String },
    section: { type: String },
    semester: { type: String },
    campus: { type: String },
    status: {
      type: String,
      enum: ['invited', 'pending_verification', 'pending_approval', 'active', 'suspended', 'inactive', 'archived', 'revoked'],
      default: 'active'
    },
    suspended_reason: { type: String },
    archived_at: { type: Date },
    archived_by: { type: String },
    joined_at: { type: Date, default: Date.now },
    updated_at: { type: Date },
    updated_by: { type: String }
  }],
  last_workspace_id: { type: String, default: null },
  remember_workspace_enabled: { type: Boolean, default: true },
  role_provisioned: { type: Boolean, default: true },
  password_changed_at: { type: Date },
  last_login_at: { type: Date },
  created_at: { type: Date, default: Date.now }
});

UserSchema.index({ email: 1, role: 1 });
UserSchema.index({ college_id: 1, role: 1, account_status: 1 });
UserSchema.index({ college_id: 1, department: 1, account_status: 1 });
UserSchema.index({ college_id: 1, student_id: 1 });
UserSchema.index({ college_id: 1, employee_id: 1 });
UserSchema.index({ college: 1, role: 1 });
UserSchema.index({ created_at: -1 });
UserSchema.index({ 'oauth_providers.provider': 1, 'oauth_providers.provider_user_id': 1 });

module.exports = mongoose.model('User', UserSchema, 'users');
