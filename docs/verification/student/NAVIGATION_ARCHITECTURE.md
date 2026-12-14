# Student Portal Navigation Architecture

All Student Portal destinations are routed inside one unified Next.js App Router layout (`StudentWorkspaceShell` via conditional delegation in `portal/src/components/layout/DashboardLayout.tsx` ONLY when `pathname.startsWith('/student')`). Admin, Teacher, Parent, and Super Admin portals keep their original `Sidebar` and `Navbar`.

## 1. Grouped Navigation Structure (`studentNavConfig.ts`)

1. **OVERVIEW**
   - Dashboard (`/student`)
2. **ATTENDANCE**
   - Mark Attendance (`/student/checkin`)
   - History (`/student/attendance`)
   - Heatmap (`/student/attendance/heatmap`)
   - Analytics (`/student/analytics`)
   - Attendance Calculator (`/student/calculator`)
   - Streaks (`/student/streaks`)
   - Correction Requests (`/student/corrections`)
3. **ACADEMICS**
   - Timetable (`/student/timetable`)
   - Subjects (`/student/subjects`)
   - Academic Calendar (`/student/calendar`)
   - Academic History (`/student/academic-history`)
4. **STUDENT SERVICES**
   - Leave Management (`/student/leave`, sub-route `/student/leave/apply`)
   - Digital Student ID (`/student/digital-id`)
   - Reports (`/student/reports`)
   - Guardian Management (`/student/guardians`)
5. **COMMUNICATION**
   - Notifications (`/student/notifications` — unread badge synced from dashboard)
   - Announcements (`/student/announcements`)
   - Help & Support (`/student/support`)
6. **INTELLIGENCE**
   - Nexa AI (`/student/ai-chat` + global draggable floating copilot `StudentFloatingNexa`)
7. **ACCOUNT**
   - Profile (`/student/profile`)
   - Security & Devices (`/student/security`)
   - Preferences (`/student/preferences`, alias `/student/settings`)
   - Onboarding Setup (`/student/onboarding`)

## 2. Mobile Navigation (`StudentMobileNav.tsx`)
- Bottom Tab Bar (`lg:hidden`): **Home** (`/student`) · **Attendance** (`/student/attendance`) · **Scan** (`/student/checkin`) · **Timetable** (`/student/timetable`) · **Profile** (`/student/profile`).
- Slide-over Navigation Drawer gives mobile users single-tap access to every group above using the exact same `STUDENT_NAV_GROUPS` source array.

## 3. Global Search (`StudentCommandPalette.tsx`) & Breadcrumbs (`StudentTopBar.tsx`)
- Keyboard shortcut `Ctrl + K` / `Cmd + K` or top-bar Search button opens the categorised command palette (`Escape` closes, keyboard Enter/Up/Down navigation supported).
- `resolveStudentRouteMeta(pathname)` computes group label, breadcrumbs (`Dashboard / Leave Management / Apply for Leave`), and active mobile title consistently.
