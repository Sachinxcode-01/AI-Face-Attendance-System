# Admin UI Control Inventory

Implemented in `portal/src/app/admin/attendance/page.tsx` and modular components under `portal/src/features/admin/attendance/components/`:

1. **`CommandKpiStrip.tsx`**: 5 live KPI cards (Live Active Classes, Today's Rate, Institutional Overall, Shortage Students, Governance Queue), WS/Polling sync badge, source tallies (`face`/`qr`/`manual`/`bulk`/`import`), Refresh control.
2. **Explorer & Corrections Tab**: Search, Department/Section/Subject filters, Status filter, Source filter, Reset filters, Export Ledger CSV button, paginated `AdminTable`, single-record **Correct** modal, immutable **Void** modal, finalised-record override acknowledgment checkbox.
3. **`LiveMonitorSessionsPanel.tsx`**: Live class cards (`eligible`, `marked`, `unrecorded`, `face/qr`), **Launch / Schedule Session** modal, **Eligible Roster** inspection modal, full session lifecycle intervention buttons (`ready`, `start`, `pause`, `resume`, `extend`, `close`, `review`, `finalise`, `cancel`, `archive`) with mandatory audit reason modal.
4. **`ManualBulkMarkingPanel.tsx`**: Session selector -> auto-loaded eligible roster + draft resume, bulk status fill (`Present`/`Absent`), **Save Draft**, **Preview Impact** modal, **Commit Sheet**, and **CSV Import** validator/committer.
5. **`AnalyticsShortagesPanel.tsx`**: Risk level filter, policy threshold override input, deterministic shortage student list (`classesNeeded`), subject breakdown, historical academic-year ledger summary.
6. **`GovernanceWorkflowsPanel.tsx`**: **Run Anomaly Scan** + resolution actions, **Detect Discrepancies** + reconciliation resolution modal, **Finalise & Lock** scope form (`section`, `subject`, `date_range`), and Lock list with controlled **Reopen** modal.
7. **Policy, Leaves & Disputes Tabs**: Preserved Versioned Policy Engine w/ Impact Preview, Leave Approval/Clarification/Reversal Queue, and Dispute Resolution Centre.
