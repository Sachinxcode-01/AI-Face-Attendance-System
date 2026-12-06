# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — CROSS-PORTAL INTEGRATION

Authoritative domain events are emitted post-commit via `emitAdminDomainEvent` (`backend/api/src/modules/admin/interconnection.service.js`) onto `events/eventBus.js`, invalidating `cache` (`t:*` + user analytics scopes) and notifying affected clients.

| Academic Mutation | Synchronised Portals & Subsystems | Authoritative Behaviour Verified |
| :--- | :--- | :--- |
| Classroom Maintenance / Unavailability (`POST /classrooms/:id/maintenance`) | Timetable Scheduling (`routes/academic.js`), Validation Centre, Admin Live Stream (`CLASSROOM_AVAILABILITY_CHANGED`) | New `POST /academic/timetable` targeting maintenance facility rejects with `409`; Validation Centre immediately flags existing timetable references |
| Timetable Created / Published / Cancelled (`routes/academic.js`, `academics.admin.routes.js`) | Student Portal (`/academic/timetable`), Teacher Portal (`/teacher`), Flutter API consumers, Nexa (`get_today_timetable`), Cache (`t:*`) | Published timetable slots visible on Student/Teacher queries; draft slots excluded from public active schedules |
| Calendar Holiday Published (`POST /calendar/:id/publish`) | `Holiday.js` sync, Student/Teacher Calendar & Timetable (`HOLIDAY_UPDATED`, `CALENDAR_PUBLISHED`), Cache (`t:*`) | Creates/updates tenant holiday record without retroactively deleting completed attendance sessions |
| Department / Programme / Subject Offering / Term / Year Activation & Closure | Admin Analytics, User Management placements/transfers, Nexa (`get_academic_structure`) | Nexa reads live campuses, departments, programmes, active years/terms, and holidays strictly scoped to caller's `college_id` |
| Student Academic Transfer / Section Placement | Historical `Attendance` preservation, Teacher roster filtering | Transferring student updates future eligibility without altering historical `Attendance.semester` |
