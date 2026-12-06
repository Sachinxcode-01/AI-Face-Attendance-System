# ENROLMENT LIFECYCLE MATRIX

| State | Allowed Transitions | Seat Impact | Attendance Eligibility | Deletion Eligibility |
| :--- | :--- | :--- | :--- | :--- |
| `draft` | `pending_approval`, `active`, `archived` | None | Denied (`403`) | Allowed if no active regs/attendance |
| `pending_approval` | `active`, `archived` | None | Denied (`403`) | Allowed if no active regs/attendance |
| `active` | `on_hold`, `temporary_break`, `withdrawn`, `transferred`, `completed` | Holds 1 section seat | Permitted (unless Hold/Subject block) | Blocked (`409` — must complete/archive) |
| `on_hold` | `active`, `withdrawn`, `completed` | Seat retained | Blocked when hold targets `attendance` | Blocked (`409`) |
| `temporary_break` | `active`, `withdrawn` | Seat retained | Blocked (`403`) | Blocked (`409`) |
| `withdrawn` | `readmission` creates NEW enrolment | Seat released | Denied (`403`) | Blocked (`409` — history preserved) |
| `transferred` | Historical read-only | Old seat released | Denied on old assignment | Blocked (`409`) |
| `completed` | `archived`, Re-admission/Completion | Seat released | Denied (`403`) | Blocked (`409`) |
| `archived` | `restore` (to `completed`/`draft` after ref check) | Seat free | Denied (`403`) | Blocked unless empty draft |
