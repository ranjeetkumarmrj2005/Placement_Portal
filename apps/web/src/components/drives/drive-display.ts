import {
  Briefcase,
  ClipboardList,
  FileSpreadsheet,
} from 'lucide-react';
import type {
  CompensationDisclosureStatus,
  DriveRecruitmentStageSummary,
  DriveRoleApplicationWindowStatus,
  DriveRolePublicationStatus,
  DriveRoleStatus,
  DriveStatus,
  JobType,
} from '@placemd/contracts';
import type { NavItem } from '../layout/portal-shell.js';
import { formatAnnualCtcLpa, formatMonthlyStipendInr } from '../../lib/compensation.js';

export const COORDINATOR_NAV: NavItem[] = [
  { id: 'drives', label: 'Recruitment Drives', shortLabel: 'Drives', icon: Briefcase },
];

export const ADMIN_NAV: NavItem[] = [
  { id: 'corrections', label: 'Record Corrections', shortLabel: 'Reviews', icon: ClipboardList },
  { id: 'register-sync', label: 'Academic Register Sync', shortLabel: 'Sync', icon: FileSpreadsheet },
  { id: 'drives', label: 'Recruitment Drives', shortLabel: 'Drives', icon: Briefcase },
];

export function handleAdminNav(id: string) {
  if (id === 'corrections') window.location.assign('/admin/corrections');
  if (id === 'register-sync') window.location.assign('/admin/register-sync');
  if (id === 'drives') window.location.assign('/admin/drives');
}

export function handleCoordinatorNav(id: string) {
  if (id === 'drives') window.location.assign('/coordinator/drives');
}

const IST_DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${IST_DATE_TIME.format(d)} IST`;
}

export function formatDisclosureComponent(
  kind: 'CTC' | 'STIPEND',
  disclosureStatus: CompensationDisclosureStatus,
  amountInr: string | null,
): string {
  if (disclosureStatus === 'UNDISCLOSED') return 'Not disclosed';
  if (disclosureStatus === 'NOT_SET' || amountInr === null) return 'Not set';
  const isZero = /^0(?:\.0+)?$/.test(amountInr.trim());
  if (kind === 'CTC') {
    const formatted = formatAnnualCtcLpa(amountInr, 'Not disclosed');
    return isZero ? `${formatted} (Zero)` : formatted;
  }
  const formatted = formatMonthlyStipendInr(amountInr, 'Not disclosed');
  return isZero ? `${formatted} (Unpaid)` : formatted;
}

export function formatRoleCompSummary(role: {
  jobType: JobType;
  ctcDisclosureStatus: CompensationDisclosureStatus;
  annualCtcInr: string | null;
  stipendDisclosureStatus: CompensationDisclosureStatus;
  monthlyStipendInr: string | null;
}): string {
  const parts: string[] = [];
  if (role.stipendDisclosureStatus !== 'NOT_SET') {
    parts.push(
      `${formatDisclosureComponent('STIPEND', role.stipendDisclosureStatus, role.monthlyStipendInr)} stipend`,
    );
  }
  if (role.ctcDisclosureStatus !== 'NOT_SET') {
    parts.push(
      `${formatDisclosureComponent('CTC', role.ctcDisclosureStatus, role.annualCtcInr)} CTC`,
    );
  }
  if (parts.length > 0) return parts.join(' · ');
  if (role.jobType === 'INTERNSHIP' || role.jobType === 'INTERNSHIP_PLUS_PPO') {
    return 'Stipend not set';
  }
  return 'CTC not set';
}

export function driveStatusBadge(status: DriveStatus): {
  label: string;
  tone: 'neutral' | 'success' | 'danger' | 'info' | 'warning';
} {
  switch (status) {
    case 'DRAFT':
      return { label: 'Draft', tone: 'neutral' };
    case 'PUBLISHED':
      return { label: 'Published', tone: 'info' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'danger' };
  }
}

export function roleStatusBadge(status: DriveRoleStatus): {
  label: string;
  tone: 'neutral' | 'success' | 'danger' | 'info' | 'warning';
} {
  switch (status) {
    case 'DRAFT':
      return { label: 'Draft', tone: 'neutral' };
    case 'PUBLISHED_OPEN':
      return { label: 'Open', tone: 'info' };
    case 'CLOSED':
      return { label: 'Closed', tone: 'neutral' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'danger' };
  }
}

export function publicationStatusBadge(status: DriveRolePublicationStatus): {
  label: string;
  tone: 'neutral' | 'success' | 'danger' | 'info' | 'warning';
} {
  switch (status) {
    case 'DRAFT':
      return { label: 'Draft', tone: 'neutral' };
    case 'PUBLISHED':
      return { label: 'Published', tone: 'info' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'danger' };
  }
}

export function applicationWindowBadge(status: DriveRoleApplicationWindowStatus): {
  label: string;
  tone: 'neutral' | 'success' | 'danger' | 'info' | 'warning';
} {
  switch (status) {
    case 'NOT_PUBLISHED':
      return { label: 'Not Published', tone: 'neutral' };
    case 'OPEN':
      return { label: 'Accepting Applications', tone: 'success' };
    case 'EXPIRED':
      return { label: 'Window Expired', tone: 'warning' };
    case 'CLOSED_MANUALLY':
      return { label: 'Closed Manually', tone: 'neutral' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'danger' };
  }
}

export function recruitmentStageBadge(stage: DriveRecruitmentStageSummary): {
  label: string;
  tone: 'neutral' | 'success' | 'danger' | 'info' | 'warning';
} {
  switch (stage) {
    case 'PREPARATION':
      return { label: 'Preparation', tone: 'neutral' };
    case 'ACCEPTING_APPLICATIONS':
      return { label: 'Accepting Applications', tone: 'success' };
    case 'APPLICATIONS_CLOSED':
      return { label: 'Applications Closed', tone: 'warning' };
    case 'COMPLETED_ARCHIVED':
      return { label: 'Completed · Archived', tone: 'neutral' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'danger' };
  }
}

export function formatDocumentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatActionLabel(action: string): string {
  const map: Record<string, string> = {
    DRIVE_CREATED: 'Drive created',
    DRIVE_UPDATED: 'Drive updated',
    DRIVE_CANCELLED: 'Drive cancelled',
    DRIVE_ROLE_CREATED: 'Role added',
    DRIVE_ROLE_UPDATED: 'Role updated',
    DRIVE_ROLE_PUBLISHED: 'Role published',
    DRIVE_ROLE_DEADLINE_CHANGED: 'Deadline updated',
    DRIVE_ROLE_REOPENED_BY_DEADLINE: 'Applications reopened',
    DRIVE_COMMON_DEADLINE_APPLIED: 'Common deadline updated',
    DRIVE_ROLE_CLOSED: 'Role closed',
    DRIVE_ROLE_CANCELLED: 'Role cancelled',
    DRIVE_COORDINATOR_ASSIGNED: 'Coordinator assigned',
    DRIVE_COORDINATOR_REVOKED: 'Coordinator removed',
    DRIVE_DOCUMENT_UPLOADED: 'PDF uploaded',
    DRIVE_DOCUMENT_REPLACED: 'PDF replaced (new version)',
    DRIVE_DOCUMENT_UPDATED: 'Document details updated',
    DRIVE_DOCUMENT_ARCHIVED: 'Document archived',
    DRIVE_DOCUMENT_PREVIEWED: 'PDF previewed',
    DRIVE_DOCUMENT_DOWNLOADED: 'PDF downloaded',
  };
  if (map[action]) return map[action];
  if (action.startsWith('DEADLINE_REVISION_')) {
    return `Deadline rev ${action.replace('DEADLINE_REVISION_', '')}`;
  }
  if (action.startsWith('ROLE_')) {
    return action
      .replace(/^ROLE_/, '')
      .replace(/_REV_(\d+)$/, ' (rev $1)')
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/^\w/, (c) => c.toUpperCase());
  }
  return action
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}
