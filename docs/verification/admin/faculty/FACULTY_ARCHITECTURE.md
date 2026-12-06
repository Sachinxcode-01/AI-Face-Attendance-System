# FACULTY ARCHITECTURE SPECIFICATION

**Module Root:** `backend/api/src/modules/faculty/`  
**API Router:** `backend/api/src/api/v1/admin/faculty/index.js` (mounted at `/api/v1/admin/faculty` via `api/v1/admin/index.js -> management.routes.js -> routes/management.js` and `/management/faculty` & `/api/management/faculty` via `app.js`).  
**Frontend Feature Root:** `portal/src/features/admin/faculty/` embedded in `portal/src/app/admin/faculty/page.tsx`.

---

## 1. Layered Ownership Design

1. **Identity Separation:** `User` (`users` collection) remains the permanent authentication identity and role store (`teacher`, `hod`, etc.). Faculty academic assignments, department appointments, workload limits, availability, substitutions, and transfers live in dedicated normalized collections. `syncUserFacultySnapshot` projects active `subject_name` and `section_name` arrays onto `User` solely for fast portal read synchronization.
2. **Backend Service Modules (`backend/api/src/modules/faculty/`):**
   - `index.js`: Unified barrel export for route and cross-module consumers.
   - `faculty.helpers.js`: Tenant resolution (`resolveCollegeContext`, `assertFacultyInTenant`), deterministic time parser (`parseTimeSlotRange`, `timeRangesOverlap`), CSV formula sanitization (`csvCell`), `User` snapshot synchronization (`syncUserFacultySnapshot`), and combined audit + domain event logging (`logFacultyAuditAndEvent`).
   - `faculty.workload.js`: Policy resolution (`resolveApplicablePolicy`), deterministic workload calculation (`calculateFacultyWorkload`), workload policy CRUD/publishing, conflict scanner (`detectFacultyConflicts`), explainable faculty recommendation engine (`recommendFacultyForOffering`), and executive dashboard metrics (`getFacultyDashboard`).
   - `faculty.assignments.js`: Department & HOD appointments (`assignDepartment`, `revokeDepartmentAssignment`), subject eligibility management, teaching/lab/coordinator assignment creation with eligibility & workload enforcement, dependency inspection (`getAssignmentDependencies`), lifecycle transitions (`activate`, `suspend`, `revoke`, `complete`, `replace`, `archive`, `restore`), draft-only deletion (`deleteAssignment`), and bulk allocation (`bulkCreateAssignments`).
   - `faculty.substitutions.js`: Availability upsert/get, substitute compatibility preview & confirmation, substitution lifecycle transitions, faculty transfer preview & atomic execution (`previewTransfer`, `confirmTransfer`), 360 timeline (`getFacultyDetailAndHistory`), CSV bulk import preview/confirm, and CSV report export.
   - `faculty.authorization.js`: Real-time runtime teaching authority verifier (`evaluateFacultySessionAuthority`).
3. **Database Collections (`backend/api/src/models/`):**
   - `FacultyDepartmentAssignment` (`faculty_department_assignments`)
   - `FacultySubjectEligibility` (`faculty_subject_eligibility`)
   - `FacultyTeachingAssignment` (`faculty_teaching_assignments`)
   - `FacultyAvailability` (`faculty_availability`)
   - `FacultyWorkloadPolicy` (`faculty_workload_policies`)
   - `FacultySubstitution` (`faculty_substitutions`)
   - `FacultyTransfer` (`faculty_transfers`)
4. **Domain Event & Audit Integration:**
   - Every state mutation writes a `FACULTY` entry via `auditService.log` and publishes one of 18 `FACULTY_*` events onto `eventBus` (`DOMAIN_EVENTS`) handled by `backend/api/src/modules/admin/interconnection.service.js`.
