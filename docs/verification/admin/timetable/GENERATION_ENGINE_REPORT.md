# AUTOMATIC GENERATION ENGINE REPORT

**Solver Location:** [timetable.solver.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/timetable/timetable.solver.js)  
**Contract Principle:** Solver outputs remain strictly un-published candidate proposals stored inside `GenerationJob.candidates[]` until explicitly saved by an administrator via `POST /generation/jobs/:jobId/select`, which produces a `draft` `TimetableVersion` subject to standard validation & publication approval.

---

## 1. Algorithmic Architecture (Bounded CSP + MRV + Backtracking)

1. **Input Grounding:** Aggregates live `SubjectOffering` + `Subject` (`theory_hours`, `practical_hours`), `Section` capacities (`AcademicEnrolment`), available `Classroom` & laboratory inventory, active `TimeSlot` teaching periods, `FacultyTeachingAssignment` / `FacultyAvailability`, and `locked` rules (`lockedRules` + external `published` rules during partial scope runs).
2. **Pre-Solve Feasibility Check:** Calculates supply vs demand before search:
   - Missing active offerings -> `infeasible`
   - Zero available classrooms -> `infeasible`
   - Required laboratory sessions when `enforce_lab_facility: true` and `labRooms === 0` or `labReqs > labRooms * slotGrid.length` -> proven `infeasible` with `diagnostics.shortages[]`
   - Total requirements > `rooms.length * slotGrid.length` -> proven `infeasible`
3. **Variable & Value Ordering:** Places laboratory/practical requirements first (MRV heuristic) against `(day, timeSlot, compatibleClassroom)` tuples scored per strategy:
   - `balanced_workload`: prefers under-loaded weekdays for the target section.
   - `minimal_gaps`: prefers periods adjacent to existing daily lectures for compact student blocks.
   - `lab_room_stability`: favors morning slots (`< 13:00`) for labs and retains consistent classrooms per section-subject pair.
4. **Bounded Execution & Outcome Classification:** Splits `max_duration_ms` across strategies; caps backtracks (`6000`); classifies `'completed'` when valid conflict-free solutions succeed, `'timed_out'` when time expires (`partial` candidates preserved), and `'infeasible'` when backtracking proves constraints unsatisfiable (without dropping subjects).
