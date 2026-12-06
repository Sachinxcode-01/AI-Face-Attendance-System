import { AcademicFieldConfig, AcademicResourceKey } from './types/academic.types';

export type DependencyType =
  | 'user'
  | 'department'
  | 'course'
  | 'subject'
  | 'section'
  | 'academic_year'
  | 'campus'
  | 'classroom'
  | 'curriculum'
  | 'subject_offering'
  | 'academic_term'
  | 'cohort'
  | 'calendar_event';

export interface ResourcePanelSpec {
  resource: AcademicResourceKey;
  title: string;
  depType: DependencyType;
  importable?: boolean;
  canPublish?: boolean;
  canDuplicate?: boolean;
  canClose?: boolean;
  canMaintenance?: boolean;
  fields: AcademicFieldConfig[];
}

export const RESOURCE_SPECS: Record<AcademicResourceKey, ResourcePanelSpec> = {
  campuses: {
    resource: 'campuses',
    title: 'Campuses',
    depType: 'campus',
    fields: [
      { key: 'name', label: 'Campus Name', required: true, placeholder: 'Main Campus' },
      { key: 'code', label: 'Campus Code', required: true, placeholder: 'MC01' },
      { key: 'address', label: 'Address', placeholder: 'Academic Road' },
      { key: 'coordinator_email', label: 'Coordinator Email', type: 'email' },
      { key: 'timezone', label: 'Timezone', placeholder: 'Asia/Kolkata' },
    ],
  },
  classrooms: {
    resource: 'classrooms',
    title: 'Classrooms & Laboratories',
    depType: 'classroom',
    importable: true,
    canMaintenance: true,
    fields: [
      { key: 'campus_id', label: 'Campus', type: 'select', optionsFrom: 'campuses' },
      { key: 'name', label: 'Facility Name', required: true, placeholder: 'Lecture Hall 201' },
      { key: 'room_number', label: 'Room Number', required: true, placeholder: 'LH-201' },
      { key: 'building', label: 'Building', placeholder: 'Block A' },
      {
        key: 'category',
        label: 'Category',
        type: 'select',
        options: [
          { label: 'Classroom', value: 'classroom' },
          { label: 'Laboratory', value: 'laboratory' },
          { label: 'Tutorial Room', value: 'tutorial_room' },
          { label: 'Seminar Hall', value: 'seminar_hall' },
          { label: 'Auditorium', value: 'auditorium' },
        ],
      },
      { key: 'capacity', label: 'Capacity', type: 'number' },
    ],
  },
  departments: {
    resource: 'departments',
    title: 'Departments',
    depType: 'department',
    importable: true,
    fields: [
      { key: 'campus_id', label: 'Campus', type: 'select', optionsFrom: 'campuses' },
      { key: 'name', label: 'Department Name', required: true, placeholder: 'Computer Science' },
      { key: 'code', label: 'Code', required: true, placeholder: 'CSE' },
      { key: 'hod_email', label: 'HOD Email', type: 'email' },
      { key: 'description', label: 'Description' },
    ],
  },
  programmes: {
    resource: 'programmes',
    title: 'Programmes & Courses',
    depType: 'course',
    importable: true,
    fields: [
      { key: 'department_id', label: 'Department', type: 'select', required: true, optionsFrom: 'departments' },
      { key: 'name', label: 'Programme Name', required: true, placeholder: 'B.E. Computer Science' },
      { key: 'code', label: 'Programme Code', required: true, placeholder: 'BECSE' },
      { key: 'qualification_type', label: 'Qualification', placeholder: 'Undergraduate' },
      { key: 'duration_years', label: 'Duration (Years)', type: 'number' },
      { key: 'total_semesters', label: 'Terms / Semesters', type: 'number' },
      { key: 'curriculum_version', label: 'Curriculum Version', placeholder: '2026' },
    ],
  },
  curricula: {
    resource: 'curricula',
    title: 'Curriculum Versions',
    depType: 'curriculum',
    canPublish: true,
    canDuplicate: true,
    fields: [
      { key: 'programme_id', label: 'Programme', type: 'select', required: true, optionsFrom: 'programmes' },
      { key: 'name', label: 'Curriculum Name', required: true, placeholder: 'R2026 CSE Scheme' },
      { key: 'version_label', label: 'Version Label', required: true, placeholder: '2026' },
      { key: 'effective_academic_year', label: 'Effective Year', placeholder: '2026-2027' },
      { key: 'min_credits', label: 'Required Credits', type: 'number' },
      { key: 'regulations', label: 'Regulations' },
    ],
  },
  subjects: {
    resource: 'subjects',
    title: 'Subject Catalogue',
    depType: 'subject',
    importable: true,
    fields: [
      { key: 'department_id', label: 'Department', type: 'select', required: true, optionsFrom: 'departments' },
      { key: 'course_id', label: 'Primary Programme', type: 'select', optionsFrom: 'programmes' },
      { key: 'name', label: 'Subject Name', required: true, placeholder: 'Data Structures' },
      { key: 'code', label: 'Subject Code', required: true, placeholder: 'CS301' },
      { key: 'semester', label: 'Semester', type: 'number' },
      { key: 'category', label: 'Category', placeholder: 'core / elective / lab' },
      { key: 'credits', label: 'Credits', type: 'number' },
      { key: 'theory_hours', label: 'Theory Hrs', type: 'number' },
      { key: 'practical_hours', label: 'Practical Hrs', type: 'number' },
    ],
  },
  'academic-years': {
    resource: 'academic-years',
    title: 'Academic Years',
    depType: 'academic_year',
    canClose: true,
    fields: [
      { key: 'name', label: 'Academic Year', required: true, placeholder: '2026-2027' },
      { key: 'start_date', label: 'Start Date', type: 'date', required: true },
      { key: 'end_date', label: 'End Date', type: 'date', required: true },
    ],
  },
  terms: {
    resource: 'terms',
    title: 'Academic Terms & Semesters',
    depType: 'academic_term',
    canClose: true,
    fields: [
      { key: 'academic_year_id', label: 'Academic Year', type: 'select', optionsFrom: 'academic_years' },
      { key: 'programme_id', label: 'Programme (optional)', type: 'select', optionsFrom: 'programmes' },
      { key: 'name', label: 'Term Name', required: true, placeholder: 'Semester 1 (Odd 2026)' },
      { key: 'academic_year', label: 'Year Label', required: true, placeholder: '2026-2027' },
      { key: 'term_number', label: 'Term #', type: 'number' },
      { key: 'start_date', label: 'Start Date', type: 'date', required: true },
      { key: 'end_date', label: 'End Date', type: 'date', required: true },
    ],
  },
  cohorts: {
    resource: 'cohorts',
    title: 'Academic Cohorts',
    depType: 'cohort',
    canClose: true,
    fields: [
      { key: 'programme_id', label: 'Programme', type: 'select', required: true, optionsFrom: 'programmes' },
      { key: 'curriculum_id', label: 'Curriculum', type: 'select', optionsFrom: 'curricula' },
      { key: 'name', label: 'Cohort Name', required: true, placeholder: 'B.E. CSE 2026-2030' },
      { key: 'code', label: 'Cohort Code', required: true, placeholder: 'CSE26' },
      { key: 'admission_year', label: 'Admission Year', type: 'number', required: true },
      { key: 'expected_completion_year', label: 'Completion Year', type: 'number', required: true },
      { key: 'current_semester', label: 'Current Term', type: 'number' },
    ],
  },
  sections: {
    resource: 'sections',
    title: 'Class Sections',
    depType: 'section',
    importable: true,
    fields: [
      { key: 'course_id', label: 'Programme', type: 'select', required: true, optionsFrom: 'programmes' },
      { key: 'term_id', label: 'Academic Term', type: 'select', optionsFrom: 'terms' },
      { key: 'cohort_id', label: 'Cohort', type: 'select', optionsFrom: 'cohorts' },
      { key: 'classroom_id', label: 'Classroom', type: 'select', optionsFrom: 'classrooms' },
      { key: 'name', label: 'Section Name', required: true, placeholder: 'A' },
      { key: 'code', label: 'Section Code', placeholder: 'CSE-A' },
      { key: 'semester', label: 'Semester', type: 'number', required: true },
      { key: 'academic_year', label: 'Academic Year', required: true, placeholder: '2026-2027' },
      { key: 'capacity', label: 'Capacity', type: 'number' },
    ],
  },
  offerings: {
    resource: 'offerings',
    title: 'Subject Offerings',
    depType: 'subject_offering',
    importable: true,
    canClose: true,
    fields: [
      { key: 'subject_id', label: 'Subject', type: 'select', required: true, optionsFrom: 'subjects' },
      { key: 'programme_id', label: 'Programme', type: 'select', optionsFrom: 'programmes' },
      { key: 'term_id', label: 'Academic Term', type: 'select', optionsFrom: 'terms' },
      { key: 'section_id', label: 'Section', type: 'select', optionsFrom: 'sections' },
      { key: 'academic_year', label: 'Academic Year', placeholder: '2026-2027' },
      { key: 'semester', label: 'Semester', type: 'number' },
      { key: 'teacher_email', label: 'Assigned Teacher Email', type: 'email' },
    ],
  },
  calendar: {
    resource: 'calendar',
    title: 'Academic Calendar Events',
    depType: 'calendar_event',
    importable: true,
    canPublish: true,
    fields: [
      { key: 'campus_id', label: 'Campus Scope', type: 'select', optionsFrom: 'campuses' },
      { key: 'department_id', label: 'Department Scope', type: 'select', optionsFrom: 'departments' },
      { key: 'title', label: 'Event Title', required: true, placeholder: 'Mid-Term Examinations' },
      {
        key: 'category',
        label: 'Category',
        type: 'select',
        options: [
          { label: 'Teaching Day', value: 'teaching_day' },
          { label: 'Holiday', value: 'holiday' },
          { label: 'Examination', value: 'examination' },
          { label: 'Semester Opening', value: 'semester_opening' },
          { label: 'Semester Closure', value: 'semester_closure' },
          { label: 'Institutional Event', value: 'institutional_event' },
          { label: 'Non-Teaching Day', value: 'non_teaching_day' },
          { label: 'Timetable Exception', value: 'timetable_exception' },
        ],
      },
      { key: 'start_date', label: 'Start Date', type: 'date', required: true },
      { key: 'end_date', label: 'End Date', type: 'date', required: true },
    ],
  },
};
