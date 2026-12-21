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
              sourceContactRevision: null,
              currentValueSnapshot: '8.62',
              currentValueScaleSnapshot: 'CGPA_10',
              proposedValue: '8.75',
              reason: 'Official revised transcript published.',
              evidenceRef: 'REF-101',
              status: 'SUBMITTED',
              reviewedByLabel: null,
              reviewReason: null,
              reviewedAt: null,
              supersededByLabel: null,
              supersededReason: null,
              supersededAt: null,
              supersededByCorrectionId: null,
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
                sourceContactRevision: 0,
                currentValueSnapshot: '+919876543210',
                currentValueScaleSnapshot: null,
                proposedValue: '+919876501234',
                reason: 'Updated primary contact number.',
                evidenceRef: null,
                status: 'APPROVED_PENDING_REGISTER_SYNC',
                reviewedByLabel: 'ADM01 Demo Admin',
                reviewReason: 'Verified contact number update request.',
                reviewedAt: '2026-12-19T17:30:00.000Z',
                supersededByLabel: null,
                supersededReason: null,
                supersededAt: null,
                supersededByCorrectionId: null,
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
              sourceContactRevision: null,
              currentRegisterRevision: 2,
              currentContactRevision: 0,
              isStaleSource: true,
              isWritebackStale: false,
              staleReason: null,
              currentValueSnapshot: '8.40',
              currentValueScaleSnapshot: 'CGPA_10',
              currentLiveValue: '8.62',
              currentLiveScoreScale: 'CGPA_10',
              proposedValue: '8.75',
              reason: 'Official re-evaluation update.',
              evidenceRef: 'REF-101',
              status: 'SUBMITTED',
              reviewedByLabel: null,
              reviewReason: null,
              reviewedAt: null,
              supersededByLabel: null,
              supersededReason: null,
              supersededAt: null,
              supersededByCorrectionId: null,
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

  it('renders cross-scale 3-way comparison and stale recovery controls without inferring missing historical scales (PM-08, PM-09)', async () => {
    const user = userEvent.setup({ delay: null });
    let resolvePayload: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(adminSession);
        if (url === `/api/records/review/corrections/${CORR_ID}/resolve-stale` && init?.method === 'POST') {
          resolvePayload = JSON.parse(String(init.body));
          return ok({ closedItem: {}, replacementItem: { id: '77777777-7777-4777-8777-777777777777' } });
        }
        if (url === '/api/records/review/corrections') {
          return ok([
            {
              id: CORR_ID,
              seasonId: SEASON_ID,
              seasonCode: '2026-27',
              studentUserId: '44444444-4444-4444-8444-444444444444',
              studentRollNumber: '26DEMO009',
              studentFullName: 'S09 Scale Review',
              programmeType: 'B_TECH',
              programmeBranch: 'ECE',
              fieldName: 'tenth_score',
              semesterNumber: null,
              scoreScale: 'CGPA_10',
              sourceRegisterRevision: 1,
              sourceContactRevision: null,
              currentRegisterRevision: 2,
              currentContactRevision: 0,
              isStaleSource: true,
              isWritebackStale: true,
              staleReason: 'Official register moved from Rev 1 to Rev 2 after approval.',
              currentValueSnapshot: '85.00',
              currentValueScaleSnapshot: 'PERCENTAGE',
              currentLiveValue: '85.00',
              currentLiveScoreScale: 'PERCENTAGE',
              proposedValue: '8.50',
              reason: 'Converting reported CBSE grade scale entry.',
              evidenceRef: 'MARKSHEET-10',
              status: 'APPROVED_PENDING_REGISTER_SYNC',
              reviewedByLabel: 'ADM01 Demo Admin',
              reviewReason: 'Verified original marksheet.',
              reviewedAt: '2026-12-20T10:00:00.000Z',
              supersededByLabel: null,
              supersededReason: null,
              supersededAt: null,
              supersededByCorrectionId: null,
              writebackIdempotencyKey: 'WB-CORR-SCALE-01',
              writebackStatus: 'PENDING_WRITEBACK',
              ackId: null,
              acknowledgedRegisterRev: null,
              acknowledgedAt: null,
              version: 2,
              createdAt: '2026-12-20T09:00:00.000Z',
              updatedAt: '2026-12-20T10:00:00.000Z',
              impactedDrives: [],
            },
          ]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);
    expect((await screen.findAllByText('Needs Stale Recovery')).length).toBeGreaterThanOrEqual(1);
    await user.click(screen.getAllByRole('button', { name: 'Resolve Stale' })[0]!);
    expect(await screen.findByText('Resolve Stale Pending Update')).toBeInTheDocument();
    expect(screen.getAllByText('85.00%').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('8.50 / 10').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('85.00 / 10')).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/Recovery Reason/i),
      'Another official update advanced the register before confirmation.',
    );
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Close & Reissue Request/i }));

    await waitFor(() => {
      expect(resolvePayload).toMatchObject({
        action: 'REISSUE_PENDING_APPROVAL',
        expectedVersion: 2,
        confirmReviewedFreshValues: true,
      });
    });
  }, 15_000);

  it('distinguishes contact revision from academic register revision & avoids duplicate advice for reissued student requests', async () => {
    const user = userEvent.setup({ delay: null });
    const REP_ID = '99999999-9999-4999-8999-999999999999';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(adminSession);
        if (url.startsWith('/api/records/review/corrections')) {
          return ok([
            {
              id: CORR_ID,
              seasonId: SEASON_ID,
              seasonCode: '2026-27',
              studentUserId: '44444444-4444-4444-8444-444444444444',
              studentRollNumber: '26DEMO008',
              studentFullName: 'S08 Demo Student',
              programmeType: 'B_TECH',
              programmeBranch: 'ECE',
              fieldName: 'contact_number',
              semesterNumber: null,
              scoreScale: null,
              sourceRegisterRevision: 1,
              sourceContactRevision: 0,
              currentRegisterRevision: 1,
              currentContactRevision: 1,
              isStaleSource: true,
              isWritebackStale: true,
              staleReason: 'Contact details changed through Season Registration or another update (contact rev 0 → 1) after approval.',
              currentValueSnapshot: '+919800000001',
              currentValueScaleSnapshot: null,
              currentLiveValue: '+919800000099',
              currentLiveScoreScale: null,
              proposedValue: '+919800000088',
              reason: 'Updated primary mobile number.',
              evidenceRef: null,
              status: 'APPROVED_PENDING_REGISTER_SYNC',
              reviewedByLabel: 'ADM01 Demo Admin',
              reviewReason: 'Approved at contact rev 0.',
              reviewedAt: '2026-12-20T10:00:00.000Z',
              supersededByLabel: null,
              supersededReason: null,
              supersededAt: null,
              supersededByCorrectionId: null,
              supersededByCorrectionStatus: null,
              writebackIdempotencyKey: 'WB-CORR-CONTACT-01',
              writebackStatus: 'PENDING_WRITEBACK',
              ackId: null,
              acknowledgedRegisterRev: null,
              acknowledgedAt: null,
              version: 2,
              createdAt: '2026-12-20T09:00:00.000Z',
              updatedAt: '2026-12-20T10:00:00.000Z',
              impactedDrives: [],
            },
          ]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const { unmount } = render(<AdminCorrectionsPage />);
    await user.click((await screen.findAllByRole('button', { name: 'Resolve Stale' }))[0]!);
    expect(await screen.findByText(/At Request \(Contact Rev 0 · Reg Rev 1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Current Live \(Contact Rev 1 · Reg Rev 1\)/i)).toBeInTheDocument();
    unmount();

    // Student side: superseded item with active reissued replacement must NOT tell student to submit a duplicate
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
              fullName: 'S09 Demo Student',
              rollNumber: '26DEMO009',
              institutionalEmail: 's09@demo.invalid',
              programmeType: 'B_TECH',
              programmeBranch: 'CSE',
              latestCgpa: '7.70',
              latestSemesterNumber: 6,
              semesterHistory: [],
              hasActiveBacklog: false,
              tenthPassingYear: 2020,
              tenthScore: '91.75',
              tenthScoreScale: 'PERCENTAGE',
              tenthBoard: 'DEMO',
              twelfthPassingYear: 2022,
              twelfthScore: '89.50',
              twelfthScoreScale: 'PERCENTAGE',
              twelfthBoard: 'DEMO',
              ugBranch: null,
              ugPassingYear: null,
              ugInstitutionName: null,
              ugCgpa: null,
              ugScoreScale: null,
              postUgWorkExperience: null,
              academicGaps: null,
              personalEmail: null,
              contactNumber: null,
              bonafideStatus: 'VERIFIED',
              bonafideVerifiedAt: null,
              registerRevision: 2,
              lastSyncedAt: null,
              registrationStatus: 'VERIFIED_ACTIVE',
            },
            verifiedOffers: [],
            corrections: [
              {
                id: CORR_ID,
                seasonId: SEASON_ID,
                fieldName: 'twelfth_score',
                semesterNumber: null,
                scoreScale: 'PERCENTAGE',
                sourceRegisterRevision: 1,
                sourceContactRevision: null,
                currentValueSnapshot: '89.50',
                currentValueScaleSnapshot: 'PERCENTAGE',
                proposedValue: '90.80',
                reason: 'Original request superseded after tenth update.',
                evidenceRef: null,
                status: 'SUPERSEDED_STALE',
                reviewedByLabel: 'ADM01 Demo Admin',
                reviewReason: 'Approved against Rev 1.',
                reviewedAt: '2026-12-20T10:00:00.000Z',
                supersededByLabel: 'ADM01 Demo Admin',
                supersededReason: 'Register moved to Rev 2; reissued for fresh review.',
                supersededAt: '2026-12-20T11:00:00.000Z',
                supersededByCorrectionId: REP_ID,
                supersededByCorrectionStatus: 'SUBMITTED',
                writebackIdempotencyKey: 'WB-OLD-01',
                writebackStatus: 'CONFLICT_REJECTED',
                ackId: null,
                acknowledgedRegisterRev: null,
                acknowledgedAt: null,
                version: 3,
                createdAt: '2026-12-20T09:00:00.000Z',
                updatedAt: '2026-12-20T11:00:00.000Z',
              },
            ],
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<StudentRecordsPage />);
    expect(
      await screen.findByText(/Do not submit a duplicate request/i),
    ).toBeInTheDocument();
  });
});
