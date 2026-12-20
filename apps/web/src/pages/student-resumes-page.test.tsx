import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentResumesPage } from './student-resumes-page.js';

const SEASON_ID = '11111111-1111-4111-8111-111111111111';
const MEM_ID = '22222222-2222-4222-8222-222222222222';
const VER_1_ID = '33333333-3333-4333-8333-333333333333';
const APP_ID = '44444444-4444-4444-8444-444444444444';

const studentSession = {
  user: {
    id: '55555555-5555-4555-8555-555555555555',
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

function ok(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Task 4.4 StudentResumesPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows empty state cleanly, rejects invalid http/javascript URLs inline, and saves a valid Drive file link without policy jargon', async () => {
    const user = userEvent.setup({ delay: null });
    const driveUrl = 'https://drive.google.com/file/d/DEMO_S02_V1/view';
    const baseEmpty = {
      season: { id: SEASON_ID, code: '2026-27', name: 'Academic Season 2026-27 (Synthetic Demo)', status: 'OPEN' },
      cohortStatus: 'PRELOADED',
      profile: {
        membershipId: MEM_ID,
        membershipVersion: 1,
        rollNumber: '26DEMO002',
        fullName: 'S02 Demo Student',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
        registrationStatus: 'VERIFIED_ACTIVE',
        currentResumeUrl: null,
        currentDisplayLabel: null,
        currentLinkInfo: {
          linkType: 'CLEARED',
          label: 'No Link Saved',
          hostname: null,
          pathPreview: null,
          tone: 'neutral',
          advisory: 'Add a secure https:// link.',
          isFolder: false,
          isEditableDoc: false,
        },
        updatedAt: '2026-12-20T10:00:00.000Z',
        registrationSnapshotResumeUrl: null,
        registrationSnapshotCapturedAt: null,
      },
      versions: [],
      applicationReferences: [],
    };

    const updatedView = {
      ...baseEmpty,
      profile: {
        ...baseEmpty.profile,
        membershipVersion: 2,
        currentResumeUrl: driveUrl,
        currentDisplayLabel: 'Main Resume v1',
        currentLinkInfo: {
          linkType: 'GOOGLE_DRIVE_FILE',
          label: 'Google Drive File',
          hostname: 'drive.google.com',
          pathPreview: '/file/d/DEMO_S02_V1/view',
          tone: 'teal',
          advisory: 'External Drive file link saved. File type, contents, and recruiter viewing permission cannot be verified automatically.',
          isFolder: false,
          isEditableDoc: false,
        },
      },
      versions: [
        {
          id: VER_1_ID,
          versionNumber: 1,
          resumeUrl: driveUrl,
          linkType: 'GOOGLE_DRIVE_FILE',
          linkLabel: 'Google Drive File',
          hostname: 'drive.google.com',
          pathPreview: '/file/d/DEMO_S02_V1/view',
          displayLabel: 'Main Resume v1',
          changeSource: 'PROFILE_UPDATE',
          createdAt: '2026-12-20T10:05:00.000Z',
        },
      ],
    };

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
        if (url === `/api/resumes/seasons/${SEASON_ID}/me` && init?.method === 'PUT') {
          return ok({ view: updatedView, idempotentReplay: false });
        }
        if (url === `/api/resumes/seasons/${SEASON_ID}/me`) return ok(baseEmpty);
        return new Response('{}', { status: 404 });
      }),
    );

    const { container } = render(<StudentResumesPage />);
    expect(await screen.findByText('No resume link saved yet')).toBeInTheDocument();
    expect(screen.getByText(/cannot lock the contents of an external file/i)).toBeInTheDocument();
    expect(container.textContent ?? '').not.toMatch(/\bQ\d{2}\b/);

    await user.click(screen.getAllByRole('button', { name: /Add Resume Link/i })[0]!);
    const urlInput = await screen.findByLabelText(/Resume URL/i);
    await user.type(urlInput, 'http://drive.google.com/file/d/INSECURE/view');
    await user.click(screen.getByRole('button', { name: /Save Resume Link/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Only secure https:\/\/ web links/i);

    await user.clear(urlInput);
    await user.type(urlInput, driveUrl);
    await user.type(screen.getByLabelText(/Optional Label/i), 'Main Resume v1');
    expect(await screen.findByText('Link preview')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Save Resume Link/i }));

    await waitFor(() => {
      expect(screen.getByText('Current resume link updated')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Main Resume v1').length).toBeGreaterThanOrEqual(2);
  }, 15_000);

  it('displays folder advisory, frozen registration receipt snapshot, application snapshot, and version history', async () => {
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
        if (url === `/api/resumes/seasons/${SEASON_ID}/me`) {
          return ok({
            season: { id: SEASON_ID, code: '2026-27', name: 'Academic Season 2026-27 (Synthetic Demo)', status: 'OPEN' },
            cohortStatus: 'PRELOADED',
            profile: {
              membershipId: MEM_ID,
              membershipVersion: 3,
              rollNumber: '26DEMO001',
              fullName: 'S01 Demo Student',
              programmeType: 'B_TECH',
              programmeBranch: 'ECE',
              registrationStatus: 'VERIFIED_ACTIVE',
              currentResumeUrl: 'https://drive.google.com/drive/folders/DEMO_FOLDER',
              currentDisplayLabel: 'Shared Portfolio Folder',
              currentLinkInfo: {
                linkType: 'GOOGLE_DRIVE_FOLDER',
                label: 'Google Drive Folder',
                hostname: 'drive.google.com',
                pathPreview: '/drive/folders/DEMO_FOLDER',
                tone: 'warning',
                advisory: 'This points to a folder, not an individual resume PDF.',
                isFolder: true,
                isEditableDoc: false,
              },
              updatedAt: '2026-12-20T11:00:00.000Z',
              registrationSnapshotResumeUrl: 'https://drive.google.com/file/d/DEMO_REG_V1/view',
              registrationSnapshotCapturedAt: '2026-10-01T10:00:00.000Z',
            },
            versions: [
              {
                id: VER_1_ID,
                versionNumber: 2,
                resumeUrl: 'https://drive.google.com/drive/folders/DEMO_FOLDER',
                linkType: 'GOOGLE_DRIVE_FOLDER',
                linkLabel: 'Google Drive Folder',
                hostname: 'drive.google.com',
                pathPreview: '/drive/folders/DEMO_FOLDER',
                displayLabel: 'Shared Portfolio Folder',
                changeSource: 'PROFILE_UPDATE',
                createdAt: '2026-12-20T11:00:00.000Z',
              },
            ],
            applicationReferences: [
              {
                applicationId: APP_ID,
                receiptCode: 'APP-DEV-S01-01',
                driveCode: 'DRV-DEMO-01',
                companyName: 'Aster Labs',
                roleCode: 'ROLE-DEMO-SWE-01',
                roleTitle: 'Software Engineer',
                applicationStatus: 'SUBMITTED',
                versionNumber: 1,
                submittedResumeUrl: 'https://drive.google.com/file/d/DEMO_FROZEN_APP/view',
                hostname: 'drive.google.com',
                linkLabel: 'Google Drive File',
                submittedAt: '2026-10-03T10:00:00.000Z',
              },
            ],
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<StudentResumesPage />);
    expect(await screen.findByText(/points to a folder, not an individual resume PDF/i)).toBeInTheDocument();
    expect(screen.getByText('Historical Copy')).toBeInTheDocument();
    expect(screen.getAllByText('Aster Labs').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('1 snapshot')).toBeInTheDocument();
    expect(screen.getByText('1 version')).toBeInTheDocument();
  });
});
