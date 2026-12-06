# SMARTFACE USER MANAGEMENT CENTRE — EXTERNAL & ENVIRONMENT BLOCKERS

| ID | Integration / Scope | Status | Observed Limitation |
| :--- | :--- | :---: | :--- |
| **UM-BLK-01** | Outbound Invitation & Recovery Email Delivery (`EmailService`) | `BLOCKED` (Environment Keys) | When production Resend/Brevo SMTP credentials are absent in `.env`, invitation and password recovery dispatches execute cleanly via non-prod mock logger (`[Email Mock]`) instead of live external inbox delivery. |
| **UM-BLK-02** | Live SIS Roster Sync (`routes/sis.js`) | `PARTIAL` (Credentials & Entitlement) | Backend SSRF/tenant hardening and OneRoster CSV validation are verified, while live upstream Campus/Banner/PowerSchool API imports require customer SIS endpoint credentials and active `sis_sync` plan entitlement. |
| **UM-BLK-03** | Interactive Headless Browser E2E Tests | Unexecuted | Portal compilation (`tsc --noEmit` + `next build`, 59/59 routes) succeeded cleanly; automated browser click-through (Playwright/Cypress) against a live Next.js + API deployment was not executed in this turn. |
| **UM-BLK-04** | Remote Atlas WAN Latency on Benchmarks | Environmental | Latency measurements reflect remote Atlas roundtrips from a local host rather than co-located cloud region API-to-DB networking. |
