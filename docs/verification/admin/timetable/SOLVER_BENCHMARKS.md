# SOLVER BENCHMARKS REPORT

**Benchmark Conditions:** 5 academic sections, 4 subjects per section (`20` offerings total: `2` theory-only + `2` theory+lab subjects -> `50` weekly teaching/laboratory session placements), `8` faculty members, `8` facilities (`6` classrooms + `2` dedicated laboratories), `30` teaching slots (`6` periods/day × `5` weekdays), executed against live Atlas-backed `startGenerationJob` (`max_duration_ms: 8000`).

---

## 1. Observed Solver Execution & Multi-Candidate Metrics

- **Job Status:** `completed`
- **Total End-to-End Execution Time (including DB reads & job save):** `1411 ms`
- **Hard Constraint Violations Across All Candidates:** `0`
- **Teaching Requirement Coverage:** `100%` (`50 / 50` required theory + lab sessions placed)

| Candidate Strategy | Solved Complete | Coverage | Quality Score | Hard Violations | Student Gaps | Assigned Slots |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `balanced_workload` | `true` | `100%` | `100%` | `0` | `0` | `50` |
| `minimal_gaps` | `true` | `100%` | `97%` | `0` | `0` | `50` |
| `lab_room_stability` | `true` | `100%` | `60%` | `0` | `4` | `50` |

---

## 2. Feasibility & Timeout Guarantees Verified

- **Proven Infeasibility Check (`test_timetable_scheduling_enterprise.js`):** When mandatory `laboratory` subject offerings exist with zero compatible `'laboratory'` rooms, pre-solve supply analysis immediately returns `status: 'infeasible'` with structured `diagnostics.shortages[]` instead of dropping required subjects or hanging search.
- **Timeout Isolation:** Each strategy executes within a strict bounded slice of `max_duration_ms` (`6000–8000 ms`) and classifies `timed_out` cleanly from proven `infeasible`.
