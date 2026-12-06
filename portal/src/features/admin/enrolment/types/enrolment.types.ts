export interface EnrolmentDashboardMetrics {
  total_admitted: number;
  pending_admissions: number;
  active_enrolments: number;
  pending_enrolments: number;
  without_section: number;
  repeat_enrolments: number;
  pending_transfers: number;
  active_holds: number;
  withdrawn_enrolments: number;
  completed_programmes: number;
  archived_enrolments: number;
  capacity_utilisation_pct: number;
}

export interface StudentAdmissionItem {
  id: string;
  student_user_id: string;
  student_name: string;
  student_email: string;
  admission_number?: string;
  registration_number?: string;
  admission_academic_year: string;
  entry_semester: number;
  department_id: string;
  department_name?: string;
  programme_id: string;
  programme_name?: string;
  programme_code?: string;
  section_id?: string;
  section_name?: string;
  status: string;
  eligibility_verified: boolean;
  approved_by?: string;
  created_at?: string;
}

export interface AcademicEnrolmentItem {
  id: string;
  student_user_id: string;
  student_name: string;
  student_email: string;
  student_id?: string;
  enrolment_type: string;
  department_id: string;
  department_name?: string;
  programme_id: string;
  programme_name?: string;
  programme_code?: string;
  section_id?: string;
  section_name?: string;
  semester_number: number;
  academic_year: string;
  roll_number?: string;
  status: string;
  start_date?: string;
  end_date?: string;
}
