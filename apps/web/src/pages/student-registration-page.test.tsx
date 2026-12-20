import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentRegistrationPage } from './student-registration-page.js';

const SEASON_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const MEM_ID = '33333333-3333-4333-8333-333333333333';

const mockSession = {
  user: {
    id: USER_ID,
    canonicalCode: 'USR-S13MT',
    fullName: 'S13 Demo M.Tech Student',
    institutionalEmail: 's13mt@demo.invalid',
    isSyntheticDemo: true,
  },
  activeRoleContext: 'STUDENT' as const,
  availableRoles: [
    { assignmentId: '44444444-4444-4444-8444-444444444444', role: 'STUDENT' as const, seasonId: SEASON_ID, canCreateDrives: false },
  ],
  csrfToken: 'a'.repeat(48),
  expiresAt: '2026-12-20T12:00:00.000Z',
  mode: 'demo' as const,
};

const baseView = {
  season: {
    id: SEASON_ID,
    code: '2026-27',
    name: 'Academic Season 2026-27 (Synthetic Demo)',
    status: 'OPEN' as const,
    startsAt: '2026-07-01T00:00:00.000Z',
    endsAt: '2027-06-30T23:59:59.000Z',
  },
  cohortStatus: 'PRELOADED' as const,
  authoritative: {
    fullName: 'S13 Demo M.Tech Student',
    institutionalEmail: 's13mt@demo.invalid',
    rollNumber: '26MTDEMO13',
    programmeType: 'M_TECH' as const,
    programmeBranch: 'AI & Data Science',
    latestCgpa: '8.85',
    latestSemesterNumber: 2,
    semesterRecords: [],
    hasActiveBacklog: false,
    tenthPassingYear: 2018,
    tenthScore: '92.40',
    tenthScoreScale: 'PERCENTAGE' as const,
    tenthBoard: 'DEMO-BOARD',
    twelfthPassingYear: 2020,
    twelfthScore: '90.20',
    twelfthScoreScale: 'PERCENTAGE' as const,
    twelfthBoard: 'DEMO-BOARD',
    ugBranch: 'ECE',
    ugPassingYear: 2024,
    ugInstitutionName: 'Demo Institute of Technology',
    ugCgpa: '8.10',
    ugScoreScale: 'CGPA_10' as const,
    postUgWorkExperience: '12 months',
    academicGaps: 0,
    registerRevision: 1,
    lastSyncedAt: '2026-10-01T09:00:00.000Z',
  },
  verification: {
    bonafideStatus: 'PENDING_REVIEW' as const,
    bonafideVerifiedAt: null,
    dateOfBirth: '2002-05-14',
    gender: null,
    nationality: 'Indian',
    isPwd: false,
  },
  studentEditable: {
    personalEmail: 'draft-s13@demo.invalid',
    contactNumber: '',
    permanentAddress: 'Demo Hostel',
    currentResumeUrl: '',
  },
  workflow: {
    membershipId: MEM_ID,
    registrationStatus: 'DRAFT' as const,
    version: 2,
    draftSavedAt: '2026-12-19T12:00:00.000Z',
    registeredAt: null,
    confirmedAt: null,
    receiptCode: null,
    submittedSnapshot: null,
    canEditDraft: true,
    canSubmit: true,
  },
};

function okResponse(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('StudentRegistrationPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('resumes draft, rejects invalid input with accessible errors, reviews, confirms, and renders receipt without policy jargon', async () => {
    const user = userEvent.setup({ delay: null });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/session') return okResponse(mockSession);
      if (url === '/api/registrations/seasons') {
        return okResponse([
          { ...baseView.season, registrationStatus: 'DRAFT' },
        ]);
      }
      if (url === `/api/registrations/seasons/${SEASON_ID}`) return okResponse(baseView);
      if (url === `/api/registrations/seasons/${SEASON_ID}/submit` && init?.method === 'POST') {
        return okResponse({
          membershipId: MEM_ID,
          seasonId: SEASON_ID,
          seasonCode: '2026-27',
          seasonName: baseView.season.name,
          registrationStatus: 'PENDING_VERIFY',
          receiptCode: 'REG-2026-27-ABCD1234',
          registeredAt: '2026-12-19T17:30:00.000Z',
          confirmedAt: '2026-12-19T17:30:00.000Z',
          submittedSnapshot: {
            snapshotVersion: 1,
            rollNumber: '26MTDEMO13',
            fullName: 'S13 Demo M.Tech Student',
            programmeType: 'M_TECH',
            programmeBranch: 'AI & Data Science',
            latestCgpa: '8.85',
            latestSemesterNumber: 2,
            hasActiveBacklog: false,
            registerRevisionAtSubmit: 1,
            bonafideStatusAtSubmit: 'PENDING_REVIEW',
            registrationStatusAtSubmit: 'PENDING_VERIFY',
            personalEmail: 'draft-s13@demo.invalid',
            contactNumber: '+919876543210',
            permanentAddressProvided: true,
            submittedResumeUrl: 'https://demo.invalid/resumes/s13mt.pdf',
            reviewAcknowledged: true,
            reviewAcknowledgedAt: '2026-12-19T17:30:00.000Z',
          },
          version: 3,
          idempotentReplay: false,
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<StudentRegistrationPage />);

    // Resumed draft email & read-only institutional details appear cleanly
    const emailInput = await screen.findByLabelText(/Personal Email/i);
    expect(emailInput).toHaveValue('draft-s13@demo.invalid');
    expect(screen.getByText('26MTDEMO13')).toBeInTheDocument();
    expect(screen.getByText('8.85')).toBeInTheDocument();
    expect(screen.getByText('Pending Review')).toBeInTheDocument();
    expect(screen.getByText('Backup contact email')).toBeInTheDocument();

    // Ensure institutional fields are NOT editable inputs and Bonafide-pending never claims "Verified · Read-only"
    expect(screen.queryByRole('textbox', { name: /Roll Number/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /CGPA/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Verified · Read-only')).not.toBeInTheDocument();

    // Ensure zero internal policy IDs or technical jargon appear in visible text
    const visibleText = container.textContent ?? '';
    expect(visibleText).not.toMatch(/\bQ\d{2}\b/);
    expect(visibleText).not.toMatch(/COHORT_PRELOADED|idempotency|clock_timestamp|RBAC/i);

    // Trigger inline validation error on invalid resume URL and missing phone
    const resumeInput = screen.getByLabelText(/Current Resume Link/i);
    await user.type(resumeInput, 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: /Review Registration/i }));
    expect(await screen.findByText(/Enter your contact mobile number/i)).toBeInTheDocument();
    expect(await screen.findByText(/Only secure https:\/\/ web links are permitted/i)).toBeInTheDocument();

    // Fix validation errors and proceed to Review
    await user.type(screen.getByLabelText(/Contact Number/i), '9876543210');
    await user.clear(resumeInput);
    await user.type(resumeInput, 'https://demo.invalid/resumes/s13mt.pdf');
    await user.click(screen.getByRole('button', { name: /Review Registration/i }));

    expect(await screen.findByRole('heading', { name: /Review Before Submitting/i })).toBeInTheDocument();
    // Review step shows full academic & verification details being acknowledged
    expect(screen.getByText(/Bonafide Certificate/i)).toBeInTheDocument();

    // Must check confirmation before submitting
    await user.click(screen.getByRole('button', { name: /Submit Registration/i }));
    expect(await screen.findByText(/Confirm that you reviewed your institutional record/i)).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Submit Registration/i }));

    await waitFor(() => {
      expect(screen.getByText('REG-2026-27-ABCD1234')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/Submitted — Pending Verification/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Provided at submission/i).length).toBe(2);
    expect(screen.getByText(/Submitted at Registration \(Immutable Record\)/i)).toBeInTheDocument();
  }, 15_000);

  it('renders a calm notice for an authenticated account not listed in the cohort', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return okResponse(mockSession);
        if (url === '/api/registrations/seasons') {
          return okResponse([{ ...baseView.season, registrationStatus: 'NOT_IN_COHORT' }]);
        }
        if (url === `/api/registrations/seasons/${SEASON_ID}`) {
          return okResponse({
            season: baseView.season,
            cohortStatus: 'NOT_IN_COHORT',
            authoritative: null,
            verification: null,
            studentEditable: null,
            workflow: null,
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<StudentRegistrationPage />);
    expect(
      await screen.findByText(/not listed in this season's graduating cohort/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit Registration/i })).not.toBeInTheDocument();
  });
});
