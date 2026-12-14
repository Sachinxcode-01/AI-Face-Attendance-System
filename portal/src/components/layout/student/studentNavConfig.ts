'use client';

import {
  LayoutDashboard,
  ScanFace,
  History,
  BarChart3,
  Calculator,
  Flame,
  MessageSquareWarning,
  CalendarDays,
  BookOpen,
  CalendarRange,
  GraduationCap,
  FileCheck2,
  IdCard,
  FileSpreadsheet,
  UsersRound,
  BellRing,
  Megaphone,
  LifeBuoy,
  Bot,
  UserRound,
  ShieldCheck,
  SlidersHorizontal,
  Grid2x2,
  Rocket,
  type LucideIcon,
} from 'lucide-react';

export interface StudentNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
  badgeKey?: 'unread_notifications' | 'pending_leaves' | 'pending_disputes';
  keywords?: string[];
}

export interface StudentNavGroup {
  id: string;
  label: string;
  items: StudentNavItem[];
}

export const STUDENT_NAV_GROUPS: StudentNavGroup[] = [
  {
    id: 'overview',
    label: 'OVERVIEW',
    items: [
      {
        label: 'Dashboard',
        href: '/student',
        icon: LayoutDashboard,
        description: 'Personal academic command centre, attendance overview, and next class',
        keywords: ['home', 'overview', 'summary'],
      },
    ],
  },
  {
    id: 'attendance',
    label: 'ATTENDANCE',
    items: [
      {
        label: 'Mark Attendance',
        href: '/student/checkin',
        icon: ScanFace,
        description: 'Unified QR and biometric classroom check-in centre',
        keywords: ['qr', 'scan', 'face', 'checkin', 'check-in'],
      },
      {
        label: 'History',
        href: '/student/attendance',
        icon: History,
        description: 'Complete attendance ledger, filters, and record inspection',
        keywords: ['logs', 'records', 'ledger'],
      },
      {
        label: 'Heatmap',
        href: '/student/attendance/heatmap',
        icon: Grid2x2,
        description: 'Daily and yearly attendance calendar matrix',
        keywords: ['matrix', 'calendar', 'heatmap'],
      },
      {
        label: 'Analytics',
        href: '/student/analytics',
        icon: BarChart3,
        description: 'Trends, risk intelligence, and subject attendance distribution',
        keywords: ['charts', 'insights', 'trends'],
      },
      {
        label: 'Attendance Calculator',
        href: '/student/calculator',
        icon: Calculator,
        description: 'Policy-aware target planner and what-if class simulator',
        keywords: ['bunk', 'planner', 'forecast', 'target'],
      },
      {
        label: 'Streaks',
        href: '/student/streaks',
        icon: Flame,
        description: 'Attendance consistency streaks and academic milestones',
        keywords: ['achievements', 'milestones'],
      },
      {
        label: 'Correction Requests',
        href: '/student/corrections',
        icon: MessageSquareWarning,
        description: 'Submit, track, and manage attendance correction disputes',
        badgeKey: 'pending_disputes',
        keywords: ['disputes', 'appeal', 'fix'],
      },
    ],
  },
  {
    id: 'academics',
    label: 'ACADEMICS',
    items: [
      {
        label: 'Timetable',
        href: '/student/timetable',
        icon: CalendarDays,
        description: 'Published class schedule, live status, and .ICS export',
        keywords: ['schedule', 'classes', 'lectures'],
      },
      {
        label: 'Subjects',
        href: '/student/subjects',
        icon: BookOpen,
        description: 'Registered subject offerings, faculty, and recovery status',
        keywords: ['courses', 'directory'],
      },
      {
        label: 'Academic Calendar',
        href: '/student/calendar',
        icon: CalendarRange,
        description: 'Institutional holidays, exams, terms, and academic events',
        keywords: ['holidays', 'exams', 'events'],
      },
      {
        label: 'Academic History',
        href: '/student/academic-history',
        icon: GraduationCap,
        description: 'Previous semesters, section assignments, and progressions',
        keywords: ['semesters', 'enrolment', 'transcript'],
      },
    ],
  },
  {
    id: 'services',
    label: 'STUDENT SERVICES',
    items: [
      {
        label: 'Leave Management',
        href: '/student/leave',
        icon: FileCheck2,
        description: 'Apply, preview affected classes, and track leave approvals',
        badgeKey: 'pending_leaves',
        keywords: ['medical', 'absence', 'apply'],
      },
      {
        label: 'Digital Student ID',
        href: '/student/digital-id',
        icon: IdCard,
        description: 'Official campus identity card with signed verification QR',
        keywords: ['id card', 'badge', 'pass'],
      },
      {
        label: 'Reports',
        href: '/student/reports',
        icon: FileSpreadsheet,
        description: 'Generate and download student-scoped attendance reports',
        keywords: ['export', 'csv', 'pdf', 'excel'],
      },
      {
        label: 'Guardian Management',
        href: '/student/guardians',
        icon: UsersRound,
        description: 'Manage guardian invitations, consent, and access permissions',
        keywords: ['parent', 'family', 'consent'],
      },
    ],
  },
  {
    id: 'communication',
    label: 'COMMUNICATION',
    items: [
      {
        label: 'Notifications',
        href: '/student/notifications',
        icon: BellRing,
        description: 'Real-time alerts, reminders, and actionable deep links',
        badgeKey: 'unread_notifications',
        keywords: ['alerts', 'inbox'],
      },
      {
        label: 'Announcements',
        href: '/student/announcements',
        icon: Megaphone,
        description: 'Institutional, department, and section announcements',
        keywords: ['notices', 'news'],
      },
      {
        label: 'Help & Support',
        href: '/student/support',
        icon: LifeBuoy,
        description: 'Help guides, FAQs, and student support requests',
        keywords: ['faq', 'tickets', 'help'],
      },
    ],
  },
  {
    id: 'intelligence',
    label: 'INTELLIGENCE',
    items: [
      {
        label: 'Nexa AI',
        href: '/student/ai-chat',
        icon: Bot,
        description: 'Contextual academic assistant backed by live student tools',
        keywords: ['copilot', 'assistant', 'chat'],
      },
    ],
  },
  {
    id: 'account',
    label: 'ACCOUNT',
    items: [
      {
        label: 'Profile',
        href: '/student/profile',
        icon: UserRound,
        description: 'Personal information and read-only institutional academic details',
        keywords: ['bio', 'avatar', 'account'],
      },
      {
        label: 'Security & Devices',
        href: '/student/security',
        icon: ShieldCheck,
        description: 'Password, 2FA, linked OAuth providers, and active sessions',
        keywords: ['mfa', 'sessions', 'password'],
      },
      {
        label: 'Preferences',
        href: '/student/preferences',
        icon: SlidersHorizontal,
        description: 'Motion, language, notifications, and workspace display defaults',
        keywords: ['settings', 'theme', 'motion'],
      },
      {
        label: 'Onboarding Setup',
        href: '/student/onboarding',
        icon: Rocket,
        description: 'Account verification, academic profile check, and initial setup',
        keywords: ['wizard', 'setup', 'verify'],
      },
    ],
  },
];

export const STUDENT_MOBILE_TABS: Array<{ label: string; href: string; icon: LucideIcon }> = [
  { label: 'Home', href: '/student', icon: LayoutDashboard },
  { label: 'Attendance', href: '/student/attendance', icon: History },
  { label: 'Scan', href: '/student/checkin', icon: ScanFace },
  { label: 'Timetable', href: '/student/timetable', icon: CalendarDays },
  { label: 'Profile', href: '/student/profile', icon: UserRound },
];

export const STUDENT_ALL_ITEMS: StudentNavItem[] = STUDENT_NAV_GROUPS.flatMap((g) => g.items);

export function resolveStudentRouteMeta(pathname: string): {
  groupLabel: string;
  item: StudentNavItem;
  breadcrumbs: Array<{ label: string; href?: string }>;
} {
  if (pathname.startsWith('/student/leave/apply')) {
    return {
      groupLabel: 'STUDENT SERVICES',
      item: {
        label: 'Apply for Leave',
        href: '/student/leave/apply',
        icon: FileCheck2,
        description: 'Create and submit a leave application with session preview',
      },
      breadcrumbs: [
        { label: 'Dashboard', href: '/student' },
        { label: 'Leave Management', href: '/student/leave' },
        { label: 'Apply for Leave' },
      ],
    };
  }

  const exact = STUDENT_ALL_ITEMS.find((i) => i.href === pathname);
  const matched =
    exact ||
    [...STUDENT_ALL_ITEMS]
      .filter((i) => i.href !== '/student' && pathname.startsWith(i.href + '/'))
      .sort((a, b) => b.href.length - a.href.length)[0] ||
    STUDENT_ALL_ITEMS[0];

  const group = STUDENT_NAV_GROUPS.find((g) => g.items.some((i) => i.href === matched.href)) || STUDENT_NAV_GROUPS[0];
  const breadcrumbs: Array<{ label: string; href?: string }> = [{ label: 'Dashboard', href: '/student' }];
  if (matched.href !== '/student') {
    breadcrumbs.push({ label: matched.label });
  }
  return { groupLabel: group.label, item: matched, breadcrumbs };
}
