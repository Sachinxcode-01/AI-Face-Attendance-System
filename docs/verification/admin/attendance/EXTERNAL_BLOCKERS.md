# External Blockers & Environment Constraints

- **MongoDB Topology Variance**: Shared/dev MongoDB standalone instances without replica sets reject multi-document transactions (`code 20`); all transactional workflows (`finaliseAttendanceScope`, `reopenFinalisedLock`) automatically fall back to ordered conditional atomic writes when standalone MongoDB is detected.
- **Standalone Interactive Browser Click-Through**: Not separately launched via Playwright against `next start` in this pass; frontend compilation, ESLint, and TypeScript strict validation passed via `next build` (`59/59` routes), and live WebSocket + API wiring match verified backend endpoints.
- **Pre-existing Schema Index Warning**: Mongoose prints `[MONGOOSE] Warning: Duplicate schema index on {"college_id":1} for model "AcademicYear"` on boot; pre-existing outside the Attendance scope and left untouched per scope discipline.
