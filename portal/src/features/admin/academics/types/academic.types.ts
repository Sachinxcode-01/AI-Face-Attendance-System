export type AcademicResourceKey =
  | 'campuses'
  | 'departments'
  | 'programmes'
  | 'curricula'
  | 'subjects'
  | 'offerings'
  | 'sections'
  | 'classrooms'
  | 'academic-years'
  | 'terms'
  | 'cohorts'
  | 'calendar';

export interface AcademicValidationIssue {
  id: string;
  severity: 'critical' | 'warning';
  category: string;
  resource_id: string;
  title: string;
  detail: string;
  target_tab: string;
}

export interface AcademicFieldConfig {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'select' | 'email';
  required?: boolean;
  options?: Array<{ label: string; value: string }>;
  optionsFrom?: keyof HierarchyOptionsData;
  placeholder?: string;
}

export interface HierarchyOptionsData {
  campuses: any[];
  departments: any[];
  programmes: any[];
  curricula: any[];
  academic_years: any[];
  terms: any[];
  cohorts: any[];
  sections: any[];
  classrooms: any[];
  subjects: any[];
  offerings: any[];
}
