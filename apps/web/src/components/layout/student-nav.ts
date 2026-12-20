import {
  Briefcase,
  CalendarClock,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Inbox,
  Link2,
  User,
} from 'lucide-react';
import type { NavItem } from './portal-shell.js';

/**
 * Single consistent Student navigation list across Season Registration,
 * Academic Record, and Resume Management so sidebar & mobile dock never drift.
 */
export const STUDENT_NAV: NavItem[] = [
  { id: 'today', label: 'Today', icon: CalendarClock },
  { id: 'registration', label: 'Season Registration', shortLabel: 'Register', icon: ClipboardCheck },
  { id: 'records', label: 'Academic Record', shortLabel: 'Record', icon: GraduationCap },
  { id: 'resumes', label: 'Resume Links', shortLabel: 'Resumes', icon: Link2 },
  { id: 'opportunities', label: 'Opportunities', shortLabel: 'Roles', icon: Briefcase },
  { id: 'applications', label: 'My Applications', shortLabel: 'Apps', icon: FileText },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'profile', label: 'My Profile', shortLabel: 'Profile', icon: User },
];

export function resolveStudentNavRoute(navId: string): string | null {
  switch (navId) {
    case 'registration':
      return '/student/registration';
    case 'records':
      return '/student/records';
    case 'resumes':
      return '/student/resumes';
    default:
      return null;
  }
}
