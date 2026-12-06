export interface DirectoryUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  custom_role?: string | null;
  department?: string | null;
  semester?: string | null;
  section?: string | null;
  course?: string | null;
  academic_year?: string | null;
  campus?: string | null;
  department_scope?: string | null;
  campus_scope?: string | null;
  college?: string | null;
  college_id?: string | null;
  student_id?: string | null;
  usn?: string | null;
  roll_number?: string | null;
  employee_id?: string | null;
  designation?: string | null;
  phone?: string | null;
  profilePhotoUrl?: string | null;
  account_status: string;
  membership_status: string;
  email_verified: boolean;
  invitation_status: string;
  mfa_enabled: boolean;
  biometric_registered: boolean;
  assigned_subjects: string[];
  assigned_sections: string[];
  permissions_override: string[];
  invited_at?: string | null;
  last_login_at?: string | null;
  version: number;
  created_at: string;
}

export interface UserFilterState {
  q: string;
  role: string;
  department: string;
  course: string;
  section: string;
  semester: string;
  academic_year: string;
  campus: string;
  account_status: string;
  email_verified: string;
  invitation_status: string;
  from: string;
  to: string;
  sort_by: string;
  sort_order: 'asc' | 'desc';
}
