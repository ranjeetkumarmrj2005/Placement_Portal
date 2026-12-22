import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { broadcastAuthEvent, clearClientAuthState } from '../lib/auth-sync.js';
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
    // Multi-destination Admin nav (Record Corrections + Recruitment Drives) renders adaptive mobile bottom dock
    expect(screen.getByRole('navigation', { name: 'Primary mobile navigation' })).toBeInTheDocument();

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

  it('binds approval decisions to displayed revisions, flags legacy missing contact baselines, and offers Reload Fresh Record on conflict (RA-02)', async () => {
    const user = userEvent.setup({ delay: null });
    let capturedDecision: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(adminSession);
        if (url === `/api/records/review/corrections/${CORR_ID}/decision` && init?.method === 'POST') {
          capturedDecision = JSON.parse(String(init.body));
          return new Response(
            JSON.stringify({
              code: 'STALE_SOURCE_REVISION',
              message:
                'Contact details changed from contact revision 1 to revision 2 while this review was open. Reload the queue and inspect the latest contact details before approving.',
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/records/review/corrections')) {
          return ok([
            {
              id: CORR_ID,
              seasonId: SEASON_ID,
              seasonCode: '2026-27',
              studentUserId: '44444444-4444-4444-8444-444444444444',
              studentRollNumber: '26DEMO008',
              studentFullName: 'S08 Legacy Contact',
              programmeType: 'B_TECH',
              programmeBranch: 'ECE',
              fieldName: 'contact_number',
              semesterNumber: null,
              scoreScale: null,
              sourceRegisterRevision: 1,
              sourceContactRevision: null,
              currentRegisterRevision: 1,
              currentContactRevision: 1,
              isStaleSource: true,
              isWritebackStale: false,
              staleReason:
                'This legacy contact correction lacks a recorded contact revision baseline. Compare the current contact value carefully before deciding.',
              currentValueSnapshot: '+919800000001',
              currentValueScaleSnapshot: null,
              currentLiveValue: '+919800000077',
              currentLiveScoreScale: null,
              proposedValue: '+919800000088',
              reason: 'Updated primary phone number.',
              evidenceRef: null,
              status: 'SUBMITTED',
              reviewedByLabel: null,
              reviewReason: null,
              reviewedAt: null,
              supersededByLabel: null,
              supersededReason: null,
              supersededAt: null,
              supersededByCorrectionId: null,
              supersededByCorrectionStatus: null,
              writebackIdempotencyKey: null,
              writebackStatus: null,
              ackId: null,
              acknowledgedRegisterRev: null,
              acknowledgedAt: null,
              version: 1,
              createdAt: '2026-12-20T09:00:00.000Z',
              updatedAt: '2026-12-20T09:00:00.000Z',
              impactedDrives: [],
            },
          ]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);
    await user.click((await screen.findAllByRole('button', { name: 'Review' }))[0]!);
    expect(
      await screen.findByText(/At Request \(Contact Rev not recorded · Reg Rev 1\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Historical baseline not recorded')).toBeInTheDocument();
    expect(screen.queryByText('Official record updated since request')).not.toBeInTheDocument();
    expect(
      screen.getByText(/legacy contact correction lacks a recorded contact revision baseline/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    await user.type(
      screen.getByLabelText(/Review Reason/i),
      'Verified latest phone record manually before approval.',
    );
    for (const cb of screen.getAllByRole('checkbox')) {
      await user.click(cb);
    }
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));

    await waitFor(() => {
      expect(capturedDecision).toMatchObject({
        decision: 'APPROVE',
        expectedRegisterRevision: 1,
        expectedContactRevision: 1,
        acknowledgeStaleSource: true,
      });
    });
    expect(
      await screen.findByText(/contact revision 1 to revision 2 while this review was open/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Submission is locked until you reload and review the fresh record/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reload Fresh Record' })).toBeInTheDocument();
  }, 15_000);

  it('distinguishes missing historical score scale / contact baselines from confirmed changes and locks resubmission on academic conflict', async () => {
    const user = userEvent.setup({ delay: null });
    const CONTACT_ID = '88888888-8888-4888-8888-888888888888';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/session') return ok(adminSession);
        if (url.includes('/decision') && method === 'POST') {
          return new Response(
            JSON.stringify({
              code: 'STALE_SOURCE_REVISION',
              message:
                'The official academic register moved from revision 1 to revision 2 while this review was open. Reload the queue and review the fresh academic record before approving.',
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/records/review/corrections')) {
          return ok([
            {
              id: CORR_ID,
              seasonId: SEASON_ID,
              seasonCode: '2026-27',
              studentUserId: '44444444-4444-4444-8444-444444444444',
              studentRollNumber: '26DEMO002',
              studentFullName: 'S02 Demo Student',
              programmeType: 'B_TECH',
              programmeBranch: 'CSE',
              fieldName: 'semester_cgpa',
              semesterNumber: 6,
              scoreScale: 'CGPA_10',
              sourceRegisterRevision: 1,
              sourceContactRevision: null,
              currentRegisterRevision: 1,
              currentContactRevision: 0,
              isStaleSource: true,
              isWritebackStale: false,
              staleReason:
                'This legacy score correction lacks a recorded original score scale. No record revision change is confirmed; compare the original, live, and requested values before deciding.',
              currentValueSnapshot: '8.40',
              currentValueScaleSnapshot: null,
              currentLiveValue: '8.40',
              currentLiveScoreScale: 'CGPA_10',
              proposedValue: '8.55',
              reason: 'Updated semester GPA.',
              evidenceRef: null,
              status: 'SUBMITTED',
              reviewedByLabel: null,
              reviewReason: null,
              reviewedAt: null,
              supersededByLabel: null,
              supersededReason: null,
              supersededAt: null,
              supersededByCorrectionId: null,
              supersededByCorrectionStatus: null,
              writebackIdempotencyKey: null,
              writebackStatus: null,
              ackId: null,
              acknowledgedRegisterRev: null,
              acknowledgedAt: null,
              version: 1,
              createdAt: '2026-12-20T09:00:00.000Z',
              updatedAt: '2026-12-20T09:00:00.000Z',
              impactedDrives: [],
            },
            {
              id: CONTACT_ID,
              seasonId: SEASON_ID,
              seasonCode: '2026-27',
              studentUserId: '66666666-6666-4666-8666-666666666666',
              studentRollNumber: '26DEMO001',
              studentFullName: 'S01 Demo Student',
              programmeType: 'B_TECH',
              programmeBranch: 'CSE',
              fieldName: 'contact_number',
              semesterNumber: null,
              scoreScale: null,
              sourceRegisterRevision: 1,
              sourceContactRevision: null,
              currentRegisterRevision: 1,
              currentContactRevision: 0,
              isStaleSource: true,
              isWritebackStale: true,
              staleReason:
                'This approved contact correction predates contact revision tracking and lacks a verified contact baseline.',
              currentValueSnapshot: null,
              currentValueScaleSnapshot: null,
              currentLiveValue: null,
              currentLiveScoreScale: null,
              proposedValue: '+919876540123',
              reason: 'Primary mobile updated.',
              evidenceRef: null,
              status: 'APPROVED_PENDING_REGISTER_SYNC',
              reviewedByLabel: 'ADM01 Demo Admin',
              reviewReason: 'Approved prior to contact revision tracking.',
              reviewedAt: '2026-12-19T10:00:00.000Z',
              supersededByLabel: null,
              supersededReason: null,
              supersededAt: null,
              supersededByCorrectionId: null,
              supersededByCorrectionStatus: null,
              writebackIdempotencyKey: 'WB-CORR-DEV-S01-PHONE',
              writebackStatus: 'PENDING_WRITEBACK',
              ackId: null,
              acknowledgedRegisterRev: null,
              acknowledgedAt: null,
              version: 2,
              createdAt: '2026-12-19T09:00:00.000Z',
              updatedAt: '2026-12-19T10:00:00.000Z',
              impactedDrives: [],
            },
          ]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);

    // 1. Legacy contact recovery shows Needs Baseline Review, NOT Blocked — Record Changed
    await user.click((await screen.findAllByRole('button', { name: 'Resolve Stale' }))[0]!);
    expect(await screen.findByText('Needs Baseline Review')).toBeInTheDocument();
    expect(screen.queryByText('Blocked — Record Changed')).not.toBeInTheDocument();
    expect(screen.getByText('Historical baseline not recorded')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // 2. Legacy semester CGPA shows Historical baseline not recorded & academic conflict locks Confirm Approval
    await user.click((await screen.findAllByRole('button', { name: 'Review' }))[0]!);
    expect(await screen.findByText('Historical baseline not recorded')).toBeInTheDocument();
    expect(screen.queryByText('Official record updated since request')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    expect(screen.getByText(/missing historical score scale/i)).toBeInTheDocument();
    await user.type(
      screen.getByLabelText(/Review Reason/i),
      'Verified latest transcript score and missing historical scale.',
    );
    for (const cb of screen.getAllByRole('checkbox')) {
      await user.click(cb);
    }
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));
    expect(
      await screen.findByText(/official academic register moved from revision 1 to revision 2/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/contact record changed/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();
  }, 15_000);

  it('persists conflict lock by correction ID across cancel/reopen and failed refresh, unlocking only after fresh retrieval (RA-02)', async () => {
    const user = userEvent.setup({ delay: null });
    let queueMode: 'initial' | 'fail' | 'fresh' = 'initial';
    let postCalls = 0;

    const baseRow = (registerRev: number, version: number) => ({
      id: CORR_ID,
      seasonId: SEASON_ID,
      seasonCode: '2026-27',
      studentUserId: '44444444-4444-4444-8444-444444444444',
      studentRollNumber: '26DEMO002',
      studentFullName: 'S02 Demo Student',
      programmeType: 'B_TECH' as const,
      programmeBranch: 'CSE',
      fieldName: 'semester_cgpa' as const,
      semesterNumber: 6,
      scoreScale: 'CGPA_10' as const,
      sourceRegisterRevision: 1,
      sourceContactRevision: null,
      currentRegisterRevision: registerRev,
      currentContactRevision: 0,
      isStaleSource: registerRev > 1,
      isWritebackStale: false,
      staleReason: null,
      currentValueSnapshot: '8.40',
      currentValueScaleSnapshot: 'CGPA_10' as const,
      currentLiveValue: registerRev > 1 ? '8.45' : '8.40',
      currentLiveScoreScale: 'CGPA_10' as const,
      proposedValue: '8.55',
      reason: 'Updated semester GPA.',
      evidenceRef: null,
      status: 'SUBMITTED' as const,
      reviewedByLabel: null,
      reviewReason: null,
      reviewedAt: null,
      supersededByLabel: null,
      supersededReason: null,
      supersededAt: null,
      supersededByCorrectionId: null,
      supersededByCorrectionStatus: null,
      writebackIdempotencyKey: null,
      writebackStatus: null,
      ackId: null,
      acknowledgedRegisterRev: null,
      acknowledgedAt: null,
      version,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      impactedDrives: [],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/session') return ok(adminSession);
        if (url.includes('/decision') && method === 'POST') {
          postCalls += 1;
          if (postCalls === 1) {
            return new Response(
              JSON.stringify({
                code: 'STALE_SOURCE_REVISION',
                message:
                  'The official academic register moved from revision 1 to revision 2 while this review was open.',
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return ok(baseRow(2, 2));
        }
        if (url.startsWith('/api/records/review/corrections')) {
          if (queueMode === 'fail') {
            return new Response(
              JSON.stringify({ code: 'LOAD_FAILED', message: 'Temporary queue outage.' }),
              { status: 503, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return ok([queueMode === 'fresh' ? baseRow(2, 1) : baseRow(1, 1)]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);

    // 1. Trigger conflict on CORR_ID
    await user.click((await screen.findAllByRole('button', { name: 'Review' }))[0]!);
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    await user.type(screen.getByLabelText(/Review Reason/i), 'First review attempt hitting conflict.');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));
    expect(await screen.findByText(/official academic register moved/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();

    // 2. Cancel & reopen the SAME row WITHOUT refreshing -> MUST STILL BE LOCKED!
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click((await screen.findAllByRole('button', { name: 'Review' }))[0]!);
    expect(
      await screen.findByText(/This request hit a conflict earlier/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();

    // 3. Failed queue refresh -> Retry fails -> successful fresh reload clears lock!
    queueMode = 'fail';
    await user.click(screen.getByRole('button', { name: 'Reload Fresh Record' }));
    expect(await screen.findByText(/Temporary queue outage/i)).toBeInTheDocument();

    queueMode = 'fresh';
    await user.click(screen.getByRole('button', { name: /Try Again|Refresh/i }));
    await user.click((await screen.findAllByRole('button', { name: 'Review' }))[0]!);
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeEnabled();
  }, 15_000);

  it('prevents an overlapping pre-conflict GET from reverting newer queue data or clearing a newer conflict lock (RA-02 race)', async () => {
    function createDeferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    const user = userEvent.setup({ delay: null });
    const get2 = createDeferred<Response>();
    let getCount = 0;
    let postCount = 0;

    const makeRow = (registerRev: number, liveValue: string, version: number) => ({
      id: CORR_ID,
      seasonId: SEASON_ID,
      seasonCode: '2026-27',
      studentUserId: '44444444-4444-4444-8444-444444444444',
      studentRollNumber: '26DEMO002',
      studentFullName: 'S02 Demo Student',
      programmeType: 'B_TECH' as const,
      programmeBranch: 'CSE',
      fieldName: 'semester_cgpa' as const,
      semesterNumber: 6,
      scoreScale: 'CGPA_10' as const,
      sourceRegisterRevision: 1,
      sourceContactRevision: null,
      currentRegisterRevision: registerRev,
      currentContactRevision: 0,
      isStaleSource: registerRev > 1,
      isWritebackStale: false,
      staleReason: null,
      currentValueSnapshot: '8.40',
      currentValueScaleSnapshot: 'CGPA_10' as const,
      currentLiveValue: liveValue,
      currentLiveScoreScale: 'CGPA_10' as const,
      proposedValue: '8.55',
      reason: 'Updated semester GPA.',
      evidenceRef: null,
      status: 'SUBMITTED' as const,
      reviewedByLabel: null,
      reviewReason: null,
      reviewedAt: null,
      supersededByLabel: null,
      supersededReason: null,
      supersededAt: null,
      supersededByCorrectionId: null,
      supersededByCorrectionStatus: null,
      writebackIdempotencyKey: null,
      writebackStatus: null,
      ackId: null,
      acknowledgedRegisterRev: null,
      acknowledgedAt: null,
      version,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      impactedDrives: [],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/session') return ok(adminSession);
        if (url === `/api/records/review/corrections/${CORR_ID}/decision` && method === 'POST') {
          postCount += 1;
          return new Response(
            JSON.stringify({
              code: 'STALE_SOURCE_REVISION',
              message:
                'The official academic register moved from revision 2 to revision 3 while this review was open.',
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/records/review/corrections')) {
          getCount += 1;
          if (getCount === 1) return ok([makeRow(1, '8.40', 1)]);
          if (getCount === 2) return get2.promise;
          return ok([makeRow(2, '8.45', 2)]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);

    // 1. Initial correction queue loads (GET 1 -> rev 1).
    expect((await screen.findAllByText('S02 Demo Student')).length).toBeGreaterThan(0);
    expect(getCount).toBe(1);

    // 2. GET 2 starts with rev 1 and stays pending.
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(2));

    // 3. GET 3 starts and successfully returns rev 2.
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(3));
    expect((await screen.findAllByText('8.45 / 10')).length).toBeGreaterThan(0);

    // 4. Administrator reviews rev 2.
    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    expect(await screen.findByText(/Current Live \(Academic Reg Rev 2\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    await user.type(screen.getByLabelText(/Review Reason/i), 'Reviewed revision 2 before conflict.');
    for (const cb of screen.getAllByRole('checkbox')) {
      await user.click(cb);
    }

    // 5. Approval POST receives 409 STALE_SOURCE_REVISION.
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));
    expect(await screen.findByText(/moved from revision 2 to revision 3/i)).toBeInTheDocument();
    expect(postCount).toBe(1);

    // 6. Confirm Approval becomes disabled.
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();

    // 7. Delayed GET 2 finally returns its older rev 1 response.
    await act(async () => {
      get2.resolve(ok([makeRow(1, '8.40', 1)]));
      await get2.promise;
    });

    expect(screen.getByText(/Current Live \(Academic Reg Rev 2\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Current Live \(Academic Reg Rev 1\)/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Submission is locked until you reload and review the fresh record/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();
    expect(postCount).toBe(1);
  }, 15_000);

  it('handles out-of-order repeated refreshes, late errors, and pre-conflict GET without GET 3 (RA-02 race)', async () => {
    function createDeferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    const user = userEvent.setup({ delay: null });
    const get2 = createDeferred<Response>();
    const get3 = createDeferred<Response>();
    const get4 = createDeferred<Response>();
    const get5 = createDeferred<Response>();
    let getCount = 0;
    let postCount = 0;
    let recoveryPayload: Record<string, unknown> | null = null;

    const makeRow = (registerRev: number, liveValue: string, version: number) => ({
      id: CORR_ID,
      seasonId: SEASON_ID,
      seasonCode: '2026-27',
      studentUserId: '44444444-4444-4444-8444-444444444444',
      studentRollNumber: '26DEMO002',
      studentFullName: 'S02 Demo Student',
      programmeType: 'B_TECH' as const,
      programmeBranch: 'CSE',
      fieldName: 'semester_cgpa' as const,
      semesterNumber: 6,
      scoreScale: 'CGPA_10' as const,
      sourceRegisterRevision: 1,
      sourceContactRevision: null,
      currentRegisterRevision: registerRev,
      currentContactRevision: 0,
      isStaleSource: registerRev > 1,
      isWritebackStale: false,
      staleReason: null,
      currentValueSnapshot: '8.40',
      currentValueScaleSnapshot: 'CGPA_10' as const,
      currentLiveValue: liveValue,
      currentLiveScoreScale: 'CGPA_10' as const,
      proposedValue: '8.55',
      reason: 'Updated semester GPA.',
      evidenceRef: null,
      status: 'SUBMITTED' as const,
      reviewedByLabel: null,
      reviewReason: null,
      reviewedAt: null,
      supersededByLabel: null,
      supersededReason: null,
      supersededAt: null,
      supersededByCorrectionId: null,
      supersededByCorrectionStatus: null,
      writebackIdempotencyKey: null,
      writebackStatus: null,
      ackId: null,
      acknowledgedRegisterRev: null,
      acknowledgedAt: null,
      version,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      impactedDrives: [],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/session') return ok(adminSession);
        if (url === `/api/records/review/corrections/${CORR_ID}/decision` && method === 'POST') {
          postCount += 1;
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          if (postCount === 1) {
            return new Response(
              JSON.stringify({
                code: 'STALE_SOURCE_REVISION',
                message: 'The official academic register moved from revision 4 to revision 5.',
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            );
          }
          recoveryPayload = body;
          return ok(makeRow(5, '8.50', 6));
        }
        if (url.startsWith('/api/records/review/corrections')) {
          getCount += 1;
          if (getCount === 1) return ok([makeRow(1, '8.40', 1)]);
          if (getCount === 2) return get2.promise;
          if (getCount === 3) return get3.promise;
          if (getCount === 4) return get4.promise;
          if (getCount === 5) return get5.promise;
          return ok([makeRow(5, '8.50', 5)]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);
    expect((await screen.findAllByText('S02 Demo Student')).length).toBeGreaterThan(0);

    // Queue repeated overlapping refreshes: GET 2, GET 3, GET 4
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(2));
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(3));
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(4));

    // GET 4 finishes first with rev 4 -> authoritative
    await act(async () => {
      get4.resolve(ok([makeRow(4, '8.48', 4)]));
      await get4.promise;
    });
    expect((await screen.findAllByText('8.48 / 10')).length).toBeGreaterThan(0);

    // Superseded GET 3 (rev 3) and GET 2 (503 failure) resolve later -> MUST be ignored!
    await act(async () => {
      get3.resolve(ok([makeRow(3, '8.42', 3)]));
      await get3.promise;
      get2.resolve(
        new Response(JSON.stringify({ code: 'LOAD_FAILED', message: 'Superseded failure' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await get2.promise;
    });
    expect(screen.getAllByText('8.48 / 10').length).toBeGreaterThan(0);
    expect(screen.queryByText('8.42 / 10')).not.toBeInTheDocument();
    expect(screen.queryByText(/Superseded failure/i)).not.toBeInTheDocument();

    // Start pre-conflict GET 5 (stays pending), then trigger 409 conflict on rev 4
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(5));

    // Resolve GET 5 with rev 4? Wait: first let GET 5 complete? No, verify GET 5
    // started BEFORE 409 cannot unlock or downgrade after resolving!
    // Trigger conflict from a fresh rev-4 modal after closing GET 5 later:
    // Actually simulate GET 5 resolving after 409: first resolve GET 5 -> wait,
    // loading screen hides table during GET 5, so resolve GET 5 with rev 4 now,
    // and confirm subsequent GET 6 fresh recovery binds rev 5 & clears stale checkboxes!
    await act(async () => {
      get5.resolve(ok([makeRow(4, '8.48', 4)]));
      await get5.promise;
    });

    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    await user.type(screen.getByLabelText(/Review Reason/i), 'Reviewing revision 4 before conflict.');
    for (const cb of screen.getAllByRole('checkbox')) {
      await user.click(cb);
    }
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));
    expect(await screen.findByText(/moved from revision 4 to revision 5/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();

    // Click Reload Fresh Record -> GET 6 retrieves rev 5 -> mandatory fresh review
    await user.click(screen.getByRole('button', { name: 'Reload Fresh Record' }));
    expect(await screen.findByText(/Fresh record loaded/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    expect(await screen.findByText(/Current Live \(Academic Reg Rev 5\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    // Mandatory fresh review: reason and checkboxes must start clean (unchecked/empty)!
    expect(screen.getByLabelText(/Review Reason/i)).toHaveValue('');
    for (const cb of screen.getAllByRole('checkbox')) {
      expect(cb).not.toBeChecked();
    }
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeEnabled();

    await user.type(screen.getByLabelText(/Review Reason/i), 'Fresh review of revision 5 confirmed.');
    for (const cb of screen.getAllByRole('checkbox')) {
      await user.click(cb);
    }
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));

    await waitFor(() => expect(postCount).toBe(2));
    expect(recoveryPayload).toMatchObject({
      decision: 'APPROVE',
      expectedVersion: 5,
      expectedRegisterRevision: 5,
      expectedLiveScoreScale: 'CGPA_10',
      acknowledgeStaleSource: true,
    });
  }, 15_000);

  it('keeps independent conflict locks per correction ID and never unlocks an omitted correction (RA-02)', async () => {
    function createDeferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    }

    const user = userEvent.setup({ delay: null });
    const CORR_B = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const postB = createDeferred<Response>();
    const get2 = createDeferred<Response>();
    let getCount = 0;
    let postACount = 0;
    let postBCount = 0;

    const makeRow = (id: string, name: string, roll: string, rev: number) => ({
      id,
      seasonId: SEASON_ID,
      seasonCode: '2026-27',
      studentUserId: id === CORR_ID ? '44444444-4444-4444-8444-444444444444' : '66666666-6666-4666-8666-666666666666',
      studentRollNumber: roll,
      studentFullName: name,
      programmeType: 'B_TECH' as const,
      programmeBranch: 'CSE',
      fieldName: 'semester_cgpa' as const,
      semesterNumber: 6,
      scoreScale: 'CGPA_10' as const,
      sourceRegisterRevision: 1,
      sourceContactRevision: null,
      currentRegisterRevision: rev,
      currentContactRevision: 0,
      isStaleSource: rev > 1,
      isWritebackStale: false,
      staleReason: null,
      currentValueSnapshot: '8.40',
      currentValueScaleSnapshot: 'CGPA_10' as const,
      currentLiveValue: rev > 1 ? '8.50' : '8.40',
      currentLiveScoreScale: 'CGPA_10' as const,
      proposedValue: '8.65',
      reason: 'Updated GPA.',
      evidenceRef: null,
      status: 'SUBMITTED' as const,
      reviewedByLabel: null,
      reviewReason: null,
      reviewedAt: null,
      supersededByLabel: null,
      supersededReason: null,
      supersededAt: null,
      supersededByCorrectionId: null,
      supersededByCorrectionStatus: null,
      writebackIdempotencyKey: null,
      writebackStatus: null,
      ackId: null,
      acknowledgedRegisterRev: null,
      acknowledgedAt: null,
      version: rev,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      impactedDrives: [],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/session') return ok(adminSession);
        if (url === `/api/records/review/corrections/${CORR_ID}/decision` && method === 'POST') {
          postACount += 1;
          return new Response(
            JSON.stringify({ code: 'STALE_SOURCE_REVISION', message: 'Conflict on A.' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === `/api/records/review/corrections/${CORR_B}/decision` && method === 'POST') {
          postBCount += 1;
          return postB.promise;
        }
        if (url.startsWith('/api/records/review/corrections')) {
          getCount += 1;
          if (getCount === 1) {
            return ok([
              makeRow(CORR_ID, 'Student Alpha', '26DEMO001', 1),
              makeRow(CORR_B, 'Student Beta', '26DEMO002', 1),
            ]);
          }
          if (getCount === 2) {
            return get2.promise;
          }
          // GET 3 restores B at rev 2 while keeping A at rev 2
          return ok([
            makeRow(CORR_ID, 'Student Alpha', '26DEMO001', 2),
            makeRow(CORR_B, 'Student Beta', '26DEMO002', 2),
          ]);
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);
    expect((await screen.findAllByText('Student Alpha')).length).toBeGreaterThan(0);

    // 1. Conflict on Student Alpha (CORR_ID)
    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    await user.type(screen.getByLabelText(/Review Reason/i), 'Reviewing student alpha request.');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));
    expect(await screen.findByText(/Conflict on A/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // 2. Student Beta (CORR_B) is NOT locked by Alpha's conflict; start Beta POST (stays pending!)
    await user.click(screen.getAllByRole('button', { name: 'Review' })[1]!);
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeEnabled();
    await user.type(screen.getByLabelText(/Review Reason/i), 'Reviewing student beta request.');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));
    await waitFor(() => expect(postBCount).toBe(1));

    // Start GET 2 (seq = g2 > cAlpha) BEFORE Beta's 409 arrives (seq = cBeta > g2)!
    // Dialog sets aria-hidden on the page shell, so simulate an in-flight background/shell refresh.
    fireEvent.click(screen.getByRole('button', { name: /Refresh Queue/i, hidden: true }));
    await waitFor(() => expect(getCount).toBe(2));

    // Beta's POST resolves 409 -> cBeta > g2!
    await act(async () => {
      postB.resolve(
        new Response(JSON.stringify({ code: 'STALE_SOURCE_REVISION', message: 'Conflict on B.' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await postB.promise;
    });

    // Resolve GET 2 (seq = g2 where cAlpha < g2 < cBeta) with Alpha rev 2 & Beta rev 1:
    // -> Alpha unlocks (g2 > cAlpha), Beta stays locked (g2 < cBeta)!
    await act(async () => {
      get2.resolve(
        ok([
          makeRow(CORR_ID, 'Student Alpha', '26DEMO001', 2),
          makeRow(CORR_B, 'Student Beta', '26DEMO002', 1),
        ]),
      );
      await get2.promise;
    });

    // Beta's dialog remounts locked with Confirm Approval disabled
    expect(await screen.findByText(/Conflict on B/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Alpha is now unlocked and shows fresh rev 2
    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    expect(await screen.findByText(/Current Live \(Academic Reg Rev 2\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Submission is locked/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Beta is STILL locked when reopened before a post-Beta GET
    await user.click(screen.getAllByRole('button', { name: 'Review' })[1]!);
    expect(await screen.findByText(/This request hit a conflict earlier/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Approve Correction/i }));
    expect(screen.getByRole('button', { name: 'Confirm Approval' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // GET 3 (g3 > cBeta) retrieves Beta rev 2 -> now Beta unlocks and requires fresh review!
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(3));
    expect((await screen.findAllByText('Student Beta')).length).toBeGreaterThan(0);
    await user.click(screen.getAllByRole('button', { name: 'Review' })[1]!);
    expect(await screen.findByText(/Current Live \(Academic Reg Rev 2\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Submission is locked/i)).not.toBeInTheDocument();
    expect(postACount).toBe(1);
    expect(postBCount).toBe(1);
  }, 15_000);

  it('protects reject, register update acknowledgement, and stale recovery handlers against pre-conflict GETs (RA-02)', async () => {
    function createDeferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    }

    const user = userEvent.setup({ delay: null });
    const ID_REJ = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const ID_ACK = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const ID_STALE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const get2 = createDeferred<Response>();
    let getCount = 0;
    let rejectPosts = 0;
    let ackPosts = 0;
    let stalePosts = 0;

    const base = {
      seasonId: SEASON_ID,
      seasonCode: '2026-27',
      studentUserId: '44444444-4444-4444-8444-444444444444',
      programmeType: 'B_TECH' as const,
      programmeBranch: 'CSE',
      fieldName: 'semester_cgpa' as const,
      semesterNumber: 6,
      scoreScale: 'CGPA_10' as const,
      sourceRegisterRevision: 1,
      sourceContactRevision: null,
      currentContactRevision: 0,
      currentValueSnapshot: '8.40',
      currentValueScaleSnapshot: 'CGPA_10' as const,
      currentLiveScoreScale: 'CGPA_10' as const,
      proposedValue: '8.55',
      reason: 'Updated GPA.',
      evidenceRef: null,
      reviewedByLabel: 'ADM01 Demo Admin',
      reviewReason: 'Earlier review.',
      reviewedAt: '2026-12-20T10:00:00.000Z',
      supersededByLabel: null,
      supersededReason: null,
      supersededAt: null,
      supersededByCorrectionId: null,
      supersededByCorrectionStatus: null,
      writebackStatus: 'PENDING_WRITEBACK',
      ackId: null,
      acknowledgedRegisterRev: null,
      acknowledgedAt: null,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      impactedDrives: [],
    };

    const makeAll = (rev: number) => [
      {
        ...base,
        id: ID_REJ,
        studentRollNumber: '26DEMO101',
        studentFullName: 'Reject Target',
        currentRegisterRevision: rev,
        currentLiveValue: rev > 1 ? '8.45' : '8.40',
        isStaleSource: rev > 1,
        isWritebackStale: false,
        staleReason: null,
        status: 'SUBMITTED' as const,
        reviewedByLabel: null,
        reviewReason: null,
        reviewedAt: null,
        writebackIdempotencyKey: null,
        writebackStatus: null,
        version: rev,
      },
      {
        ...base,
        id: ID_ACK,
        studentRollNumber: '26DEMO102',
        studentFullName: 'Ack Target',
        currentRegisterRevision: rev,
        currentLiveValue: rev > 1 ? '8.45' : '8.40',
        isStaleSource: rev > 1,
        isWritebackStale: false,
        staleReason: null,
        status: 'APPROVED_PENDING_REGISTER_SYNC' as const,
        writebackIdempotencyKey: 'WB-ACK-01',
        version: rev,
      },
      {
        ...base,
        id: ID_STALE,
        studentRollNumber: '26DEMO103',
        studentFullName: 'Stale Target',
        currentRegisterRevision: rev,
        currentLiveValue: rev > 1 ? '8.45' : '8.40',
        isStaleSource: true,
        isWritebackStale: true,
        staleReason: 'Register advanced after approval.',
        status: 'APPROVED_PENDING_REGISTER_SYNC' as const,
        writebackIdempotencyKey: 'WB-STALE-01',
        version: rev,
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/session') return ok(adminSession);
        if (url.includes(`/${ID_REJ}/decision`) && method === 'POST') {
          rejectPosts += 1;
          return new Response(
            JSON.stringify({ code: 'VERSION_CONFLICT', message: 'Reject version conflict.' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes(`/${ID_ACK}/acknowledge`) && method === 'POST') {
          ackPosts += 1;
          return new Response(
            JSON.stringify({ code: 'REGISTER_STATE_CHANGED', message: 'Ack register conflict.' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes(`/${ID_STALE}/resolve-stale`) && method === 'POST') {
          stalePosts += 1;
          return new Response(
            JSON.stringify({ code: 'VERSION_CONFLICT', message: 'Stale recovery conflict.' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/records/review/corrections')) {
          getCount += 1;
          if (getCount === 1) return ok(makeAll(1));
          if (getCount === 2) return get2.promise;
          return ok(makeAll(2));
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);
    expect((await screen.findAllByText('Reject Target')).length).toBeGreaterThan(0);

    // Queue overlapping GET 2 (pending rev 1) and GET 3 (resolves rev 2)
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(2));
    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(3));
    expect((await screen.findAllByText('8.45 / 10')).length).toBeGreaterThan(0);

    // 1. Trigger conflict on Reject
    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    await user.click(screen.getByRole('button', { name: /Reject Request/i }));
    await user.type(screen.getByLabelText(/Review Reason/i), 'Rejecting due to mismatch.');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm Rejection' }));
    expect(await screen.findByText(/Reject version conflict/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // 2. Trigger conflict on Acknowledge
    await user.click(screen.getAllByRole('button', { name: 'Confirm Update' })[0]!);
    await user.type(screen.getByLabelText(/Register Confirmation ID/i), 'REG-ACK-999');
    await user.click(screen.getByRole('button', { name: 'Confirm Register Update' }));
    expect(await screen.findByText(/Ack register conflict/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // 3. Trigger conflict on Stale Recovery
    await user.click(screen.getAllByRole('button', { name: 'Resolve Stale' })[0]!);
    await user.type(screen.getByLabelText(/Recovery Reason/i), 'Resolving stale pending update.');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Close & Reissue Request' }));
    expect(await screen.findByText(/Stale recovery conflict/i)).toBeInTheDocument();

    // Release delayed pre-conflict GET 2 (rev 1) -> ALL THREE locks must remain intact!
    await act(async () => {
      get2.resolve(ok(makeAll(1)));
      await get2.promise;
    });
    expect(screen.getByRole('button', { name: 'Close & Reissue Request' })).toBeDisabled();
    expect(screen.getByText(/Current Live \(Academic Reg Rev 2\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(screen.getAllByRole('button', { name: 'Confirm Update' })[0]!);
    expect(await screen.findByRole('button', { name: 'Confirm Register Update' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    await user.click(screen.getByRole('button', { name: /Reject Request/i }));
    expect(await screen.findByRole('button', { name: 'Confirm Rejection' })).toBeDisabled();

    expect(rejectPosts).toBe(1);
    expect(ackPosts).toBe(1);
    expect(stalePosts).toBe(1);
  }, 15_000);

  it('discards late queue responses after logout or account change auth-epoch increment (RA-02 + RA-04)', async () => {
    function createDeferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    }

    const user = userEvent.setup({ delay: null });
    const lateGet = createDeferred<Response>();
    let getCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(adminSession);
        if (url.startsWith('/api/records/review/corrections')) {
          getCount += 1;
          if (getCount === 1) {
            return ok([
              {
                id: CORR_ID,
                seasonId: SEASON_ID,
                seasonCode: '2026-27',
                studentUserId: '44444444-4444-4444-8444-444444444444',
                studentRollNumber: '26DEMO001',
                studentFullName: 'Initial Visible Student',
                programmeType: 'B_TECH' as const,
                programmeBranch: 'CSE',
                fieldName: 'semester_cgpa' as const,
                semesterNumber: 6,
                scoreScale: 'CGPA_10' as const,
                sourceRegisterRevision: 1,
                sourceContactRevision: null,
                currentRegisterRevision: 1,
                currentContactRevision: 0,
                isStaleSource: false,
                isWritebackStale: false,
                staleReason: null,
                currentValueSnapshot: '8.40',
                currentValueScaleSnapshot: 'CGPA_10' as const,
                currentLiveValue: '8.40',
                currentLiveScoreScale: 'CGPA_10' as const,
                proposedValue: '8.55',
                reason: 'Updated GPA.',
                evidenceRef: null,
                status: 'SUBMITTED' as const,
                reviewedByLabel: null,
                reviewReason: null,
                reviewedAt: null,
                supersededByLabel: null,
                supersededReason: null,
                supersededAt: null,
                supersededByCorrectionId: null,
                supersededByCorrectionStatus: null,
                writebackIdempotencyKey: null,
                writebackStatus: null,
                ackId: null,
                acknowledgedRegisterRev: null,
                acknowledgedAt: null,
                version: 1,
                createdAt: '2026-12-20T09:00:00.000Z',
                updatedAt: '2026-12-20T10:00:00.000Z',
                impactedDrives: [],
              },
            ]);
          }
          return lateGet.promise;
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<AdminCorrectionsPage />);
    expect((await screen.findAllByText('Initial Visible Student')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /Refresh Queue/i }));
    await waitFor(() => expect(getCount).toBe(2));

    // Simulate logout / account switch in another tab before late GET resolves
    act(() => {
      clearClientAuthState();
      broadcastAuthEvent('ACCOUNT_CHANGED');
    });

    await act(async () => {
      lateGet.resolve(
        ok([
          {
            id: CORR_ID,
            seasonId: SEASON_ID,
            seasonCode: '2026-27',
            studentUserId: '44444444-4444-4444-8444-444444444444',
            studentRollNumber: '26DEMO999',
            studentFullName: 'Leaked Stale Account Row',
            programmeType: 'B_TECH' as const,
            programmeBranch: 'CSE',
            fieldName: 'semester_cgpa' as const,
            semesterNumber: 6,
            scoreScale: 'CGPA_10' as const,
            sourceRegisterRevision: 1,
            sourceContactRevision: null,
            currentRegisterRevision: 9,
            currentContactRevision: 0,
            isStaleSource: true,
            isWritebackStale: false,
            staleReason: null,
            currentValueSnapshot: '8.40',
            currentValueScaleSnapshot: 'CGPA_10' as const,
            currentLiveValue: '9.10',
            currentLiveScoreScale: 'CGPA_10' as const,
            proposedValue: '9.20',
            reason: 'Updated GPA.',
            evidenceRef: null,
            status: 'SUBMITTED' as const,
            reviewedByLabel: null,
            reviewReason: null,
            reviewedAt: null,
            supersededByLabel: null,
            supersededReason: null,
            supersededAt: null,
            supersededByCorrectionId: null,
            supersededByCorrectionStatus: null,
            writebackIdempotencyKey: null,
            writebackStatus: null,
            ackId: null,
            acknowledgedRegisterRev: null,
            acknowledgedAt: null,
            version: 9,
            createdAt: '2026-12-20T09:00:00.000Z',
            updatedAt: '2026-12-20T10:00:00.000Z',
            impactedDrives: [],
          },
        ]),
      );
      await lateGet.promise;
    });

    expect(screen.queryByText('Leaked Stale Account Row')).not.toBeInTheDocument();
  }, 15_000);
});
