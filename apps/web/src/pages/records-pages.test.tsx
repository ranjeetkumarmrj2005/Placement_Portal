import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminCorrectionsPage } from './admin-corrections-page.js';
import { StudentRecordsPage } from './student-records-page.js';

const SEASON_ID = '11111111-1111-4111-8111-111111111111';
const MEM_ID = '22222222-2222-4222-8222-222222222222';
const CORR_ID = '33333333-3333-4333-8333-333333333333';

const studentSession = {
  user: {
    id: '44444444-4444-4444-8444-444444444444',
    canonicalCode: 'USR-S01',
    fullName: 'S01 Demo Student',
    institutionalEmail: 's01@demo.invalid',
    isSyntheticDemo: true,
  },
  activeRoleContext: 'STUDENT' as const,
  availableRoles: [],
  csrfToken: 'c'.repeat(48),
  expiresAt: '2026-12-20T12:00:00.000Z',
  mode: 'demo' as const,
};

const adminSession = {
  ...studentSession,
  user: {
    ...studentSession.user,
    id: '55555555-5555-4555-8555-555555555555',
    canonicalCode: 'USR-ADM01',
    fullName: 'ADM01 Demo Admin',
    institutionalEmail: 'admin01@demo.invalid',
  },
  activeRoleContext: 'ADMIN' as const,
};

function ok(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Task 4.3 Student & Admin Academic Record Correction pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders read-only academics, LPA/INR-month offer formatting, semester history, and submits a correction without policy jargon', async () => {
    const user = userEvent.setup({ delay: null });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(studentSession);
        if (url === '/api/registrations/seasons') {
          return ok([
            {
              id: SEASON_ID,
              code: '2026-27',
              name: 'Academic Season 2026-27 (Synthetic Demo)',
              status: 'OPEN',
              startsAt: '2026-07-01T00:00:00.000Z',
              endsAt: '2027-06-30T23:59:59.000Z',
              registrationStatus: 'VERIFIED_ACTIVE',
            },
          ]);
        }
        if (url === `/api/records/seasons/${SEASON_ID}/me`) {
          return ok({
            season: { id: SEASON_ID, code: '2026-27', name: 'Academic Season 2026-27 (Synthetic Demo)', status: 'OPEN' },
            cohortStatus: 'PRELOADED',
            academic: {
              membershipId: MEM_ID,
              fullName: 'S01 Demo Student',
              rollNumber: '26DEMO001',
              institutionalEmail: 's01@demo.invalid',
              programmeType: 'B_TECH',
              programmeBranch: 'CSE',
              latestCgpa: '8.62',
              latestSemesterNumber: 6,
              semesterHistory: [
                { programmeType: 'B_TECH', semesterNumber: 6, cgpaValue: '8.62', isLatest: true, registerRevision: 2, verifiedAt: '2026-10-05T10:00:00.000Z' },
                { programmeType: 'B_TECH', semesterNumber: 6, cgpaValue: '8.40', isLatest: false, registerRevision: 1, verifiedAt: '2026-10-01T10:00:00.000Z' },
              ],
              hasActiveBacklog: false,
              tenthPassingYear: 2020,
              tenthScore: '91.00',
              tenthScoreScale: 'PERCENTAGE',
              tenthBoard: 'DEMO-BOARD',
              twelfthPassingYear: 2022,
              twelfthScore: '89.50',
              twelfthScoreScale: 'PERCENTAGE',
              twelfthBoard: 'DEMO-BOARD',
              ugBranch: null,
              ugPassingYear: null,
              ugInstitutionName: null,
              ugCgpa: null,
              ugScoreScale: null,
              postUgWorkExperience: null,
              academicGaps: null,
              personalEmail: 's01-p@demo.invalid',
              contactNumber: '+919876543210',
              bonafideStatus: 'VERIFIED',
              bonafideVerifiedAt: '2026-10-01T09:00:00.000Z',
              registerRevision: 2,
              lastSyncedAt: '2026-10-05T10:00:00.000Z',
              registrationStatus: 'VERIFIED_ACTIVE',
            },
            verifiedOffers: [
              {
                id: '66666666-6666-4666-8666-666666666666',
                offerCode: 'OFR-AST-01',
                companyName: 'Aster Labs',
                jobType: 'INTERNSHIP_PLUS_FTE',
                isPrefinalPpo: false,
                offerOrigin: 'ON_CAMPUS_CURRENT_SEASON',
                annualCtcInr: '1250000.00',
                monthlyStipendInr: '30000.00',
                verificationStatus: 'RECONCILED_ACKNOWLEDGED',
                verifiedAt: '2026-10-05T10:00:00.000Z',
                driveCancelledReviewFlag: false,
              },
            ],
            corrections: [],
          });
        }
        if (url === `/api/records/seasons/${SEASON_ID}/corrections` && init?.method === 'POST') {
          return ok({
            idempotentReplay: false,
            item: {
              id: CORR_ID,
              seasonId: SEASON_ID,
              fieldName: 'semester_cgpa',
              semesterNumber: 6,
              scoreScale: 'CGPA_10',
              sourceRegisterRevision: 2,
              currentValueSnapshot: '8.62',
              proposedValue: '8.75',
              reason: 'Official revised transcript published.',
              evidenceRef: 'REF-101',
              status: 'SUBMITTED',
              reviewedByLabel: null,
              reviewReason: null,
              reviewedAt: null,
              writebackIdempotencyKey: null,
              writebackStatus: null,
              ackId: null,
              acknowledgedRegisterRev: null,
              acknowledgedAt: null,
              version: 1,
              createdAt: '2026-12-19T17:00:00.000Z',
              updatedAt: '2026-12-19T17:00:00.000Z',
            },
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const { container } = render(<StudentRecordsPage />);
    expect(await screen.findByText('₹30,000/month stipend · ₹12.5 LPA CTC')).toBeInTheDocument();
    expect(screen.getByText('Latest Overall')).toBeInTheDocument();
    expect(screen.getByText('Earlier Revision')).toBeInTheDocument();
    expect(container.textContent ?? '').not.toMatch(/\bQ\d{2}\b/);
    expect(container.textContent ?? '').not.toMatch(/Writeback|Reconcile Sync|Newer Rev|year\(s\)/i);

    await user.click(screen.getByRole('button', { name: /Request Correction/i }));
    await user.type(await screen.findByLabelText(/Requested Value/i), '8.75');
    await user.type(screen.getByLabelText(/Reason for Correction/i), 'Official revised transcript published.');
    await user.click(screen.getByRole('button', { name: /Submit Request/i }));

    await waitFor(() => {
      expect(screen.getByText(/Correction request submitted for review/i)).toBeInTheDocument();
    });
  }, 15_000);

  it('distinguishes earlier-semester updates from Latest Overall and displays awaiting-update status cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(studentSession);
        if (url === '/api/registrations/seasons') {
          return ok([
            {
              id: SEASON_ID,
              code: '2026-27',
              name: 'Academic Season 2026-27 (Synthetic Demo)',
              status: 'OPEN',
              startsAt: '2026-07-01T00:00:00.000Z',
              endsAt: '2027-06-30T23:59:59.000Z',
              registrationStatus: 'VERIFIED_ACTIVE',
            },
          ]);
        }
        if (url === `/api/records/seasons/${SEASON_ID}/me`) {
          return ok({
            season: { id: SEASON_ID, code: '2026-27', name: 'Academic Season 2026-27 (Synthetic Demo)', status: 'OPEN' },
            cohortStatus: 'PRELOADED',
            academic: {
              membershipId: MEM_ID,
              fullName: 'S01 Demo Student',
              rollNumber: '26DEMO001',
              institutionalEmail: 's01@demo.invalid',
              programmeType: 'B_TECH',
              programmeBranch: 'CSE',
              latestCgpa: '8.62',
              latestSemesterNumber: 6,
              semesterHistory: [
                { programmeType: 'B_TECH', semesterNumber: 6, cgpaValue: '8.62', isLatest: true, registerRevision: 1, verifiedAt: '2026-10-01T10:00:00.000Z' },
                { programmeType: 'B_TECH', semesterNumber: 4, cgpaValue: '8.05', isLatest: false, registerRevision: 2, verifiedAt: '2026-10-05T10:00:00.000Z' },
                { programmeType: 'B_TECH', semesterNumber: 4, cgpaValue: '7.80', isLatest: false, registerRevision: 1, verifiedAt: '2026-10-01T10:00:00.000Z' },
              ],
              hasActiveBacklog: false,
              tenthPassingYear: 2020,
              tenthScore: '91.00',
              tenthScoreScale: 'PERCENTAGE',
              tenthBoard: 'DEMO-BOARD',
              twelfthPassingYear: 2022,
              twelfthScore: '89.50',
              twelfthScoreScale: 'PERCENTAGE',
              twelfthBoard: 'DEMO-BOARD',
              ugBranch: null,
              ugPassingYear: null,
              ugInstitutionName: null,
              ugCgpa: null,
              ugScoreScale: null,
              postUgWorkExperience: null,
              academicGaps: 1,
              personalEmail: 's01-p@demo.invalid',
              contactNumber: '+919876543210',
              bonafideStatus: 'VERIFIED',
              bonafideVerifiedAt: '2026-10-01T09:00:00.000Z',
              registerRevision: 2,
              lastSyncedAt: '2026-10-05T10:00:00.000Z',
              registrationStatus: 'VERIFIED_ACTIVE',
            },
            verifiedOffers: [],
            corrections: [
              {
                id: CORR_ID,
                seasonId: SEASON_ID,
                fieldName: 'contact_number',
                semesterNumber: null,
                scoreScale: null,
                sourceRegisterRevision: 2,
                currentValueSnapshot: '+919876543210',
                proposedValue: '+919876501234',
                reason: 'Updated primary contact number.',
                evidenceRef: null,
                status: 'APPROVED_PENDING_REGISTER_SYNC',
                reviewedByLabel: 'ADM01 Demo Admin',
                reviewReason: 'Verified contact number update request.',
                reviewedAt: '2026-12-19T17:30:00.000Z',
                writebackIdempotencyKey: 'WB-CORR-TEST-01',
                writebackStatus: 'PENDING_WRITEBACK',
                ackId: null,
                acknowledgedRegisterRev: null,
                acknowledgedAt: null,
                version: 2,
                createdAt: '2026-12-19T17:00:00.000Z',
                updatedAt: '2026-12-19T17:30:00.000Z',
              },
            ],
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<StudentRecordsPage />);
    expect(await screen.findByText('Current (Sem 4)')).toBeInTheDocument();
    expect(screen.getByText('Approved — Awaiting Update')).toBeInTheDocument();
    expect(screen.getByText('Register: Queued for Register')).toBeInTheDocument();
    expect(screen.queryByText(/Pending Writeback/i)).not.toBeInTheDocument();
  });

  it('renders Admin review queue with institutional language, singular role label, no dead 1-item mobile dock, and single commit button', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(adminSession);
        if (url === '/api/records/review/corrections') {
          return ok([
            {
              id: CORR_ID,
              seasonId: SEASON_ID,
              seasonCode: '2026-27',
              studentUserId: '44444444-4444-4444-8444-444444444444',
              studentRollNumber: '26DEMO001',
              studentFullName: 'S01 Demo Student',
              programmeType: 'B_TECH',
              programmeBranch: 'CSE',
              fieldName: 'semester_cgpa',
              semesterNumber: 6,
              scoreScale: 'CGPA_10',
              sourceRegisterRevision: 1,
              currentRegisterRevision: 2,
              isStaleSource: true,
              currentValueSnapshot: '8.40',
              currentLiveValue: '8.62',
              proposedValue: '8.75',
              reason: 'Official re-evaluation update.',
              evidenceRef: 'REF-101',
              status: 'SUBMITTED',
              reviewedByLabel: null,
              reviewReason: null,
              reviewedAt: null,
              writebackIdempotencyKey: null,
              writebackStatus: null,
              ackId: null,
              acknowledgedRegisterRev: null,
              acknowledgedAt: null,
              version: 1,
              createdAt: '2026-12-19T17:00:00.000Z',
              updatedAt: '2026-12-19T17:00:00.000Z',
              impactedDrives: [
                {
                  driveCode: 'DRV-DEMO-01',
                  companyName: 'Aster Labs',
                  roleCode: 'ROLE-DEMO-SWE-01',
                  roleTitle: 'Software Engineer',
                  linkType: 'ROSTER',
                },
              ],
            },
          ]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const { container } = render(<AdminCorrectionsPage />);
    expect((await screen.findAllByText('S01 Demo Student')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 role').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/role\(s\)/i)).not.toBeInTheDocument();
    expect(container.textContent ?? '').not.toMatch(/Newer Rev Exists|Reconcile Sync|writeback/i);
    // Single-destination Admin nav hides redundant mobile bottom dock
    expect(screen.queryByRole('navigation', { name: 'Primary mobile navigation' })).not.toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    expect(await screen.findByText('Official record updated since request')).toBeInTheDocument();
    expect(screen.getByText(/Aster Labs/i)).toBeInTheDocument();
    expect(screen.getByText(/will not automatically alter drive rosters/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeInTheDocument();
  });
});
