import type { DriveDetailView, DriveDirectoryResponse, SessionResponse } from '@placemd/contracts';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DrivesDirectoryPage } from './drives-directory-page.js';
import { DriveWorkspacePage } from './drive-workspace-page.js';

vi.mock('@tanstack/react-router', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router');
  return {
    ...actual,
    useParams: () => ({ driveId: '11111111-1111-4111-8111-111111111111' }),
    useLocation: () => ({ pathname: '/coordinator/drives/11111111-1111-4111-8111-111111111111' }),
  };
});

const coordSession: SessionResponse = {
  user: {
    id: 'u-c02',
    canonicalCode: 'USR-C02',
    fullName: 'C02 Demo Coordinator',
    institutionalEmail: 'coord02@demo.invalid',
    isSyntheticDemo: true,
  },
  activeRoleContext: 'COORDINATOR',
  availableRoles: [
    { assignmentId: 'a-c02', role: 'COORDINATOR', seasonId: 's-26', canCreateDrives: true },
  ],
  csrfToken: 'csrf-tok-1',
  expiresAt: '2027-01-01T00:00:00.000Z',
  mode: 'demo',
};

function ok(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

const sampleDirectory: DriveDirectoryResponse = {
  items: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      driveCode: 'DRV-REV-51-MULTI',
      seasonId: 's-26',
      seasonCode: '2026-27',
      seasonName: 'Academic Season 2026-27',
      seasonStatus: 'OPEN',
      companyName: 'Horizon Labs',
      driveTitle: 'Engineering & Research Track',
      allowMultipleRoles: true,
      status: 'PUBLISHED',
      recruitmentStageSummary: 'ACCEPTING_APPLICATIONS',
      isAssigned: true,
      myAssignmentScope: 'FULL_COORDINATOR',
      myAssignmentStatus: 'ACTIVE',
      isSelfParticipant: false,
      canManage: true,
      assignedCoordinators: [
        {
          userId: 'u-c02',
          canonicalCode: 'USR-C02',
          fullName: 'C02 Demo Coordinator',
          userStatus: 'ACTIVE',
          scope: 'FULL_COORDINATOR',
          status: 'ACTIVE',
        },
      ],
      roles: [
        {
          id: 'r-1',
          roleCode: 'ROLE-REV-51-SWE',
          title: 'Software Engineer — Platform',
          jobType: 'FTE',
          status: 'PUBLISHED_OPEN',
          publicationStatus: 'PUBLISHED',
          applicationWindowStatus: 'OPEN',
          ctcDisclosureStatus: 'DISCLOSED',
          annualCtcInr: '1650000.00',
          stipendDisclosureStatus: 'NOT_SET',
          monthlyStipendInr: null,
          cutoffAt: '2027-03-15T12:30:00.000Z',
          locations: ['Bengaluru'],
        },
        {
          id: 'r-2',
          roleCode: 'ROLE-REV-51-INT',
          title: 'Research Intern + PPO',
          jobType: 'INTERNSHIP_PLUS_PPO',
          status: 'PUBLISHED_OPEN',
          publicationStatus: 'PUBLISHED',
          applicationWindowStatus: 'OPEN',
          ctcDisclosureStatus: 'UNDISCLOSED',
          annualCtcInr: null,
          stipendDisclosureStatus: 'DISCLOSED',
          monthlyStipendInr: '35000.00',
          cutoffAt: '2027-03-20T12:30:00.000Z',
          locations: ['Hyderabad'],
        },
      ],
      earliestOpenCutoffAt: '2027-03-15T12:30:00.000Z',
      isCompleted: false,
      isHistoricalSeason: false,
      version: 1,
      createdAt: '2026-12-18T08:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      driveCode: 'DRV-HIST-25-01',
      seasonId: 's-25',
      seasonCode: '2025-26',
      seasonName: 'Academic Season 2025-26',
      seasonStatus: 'ARCHIVED',
      companyName: 'Vertex Analytics',
      driveTitle: '2025-26 Campus Hiring',
      allowMultipleRoles: false,
      status: 'PUBLISHED',
      recruitmentStageSummary: 'COMPLETED_ARCHIVED',
      isAssigned: false,
      myAssignmentScope: null,
      myAssignmentStatus: null,
      isSelfParticipant: false,
      canManage: false,
      assignedCoordinators: [],
      roles: [
        {
          id: 'r-h1',
          roleCode: 'ROLE-HIST-DA-01',
          title: 'Data Analyst',
          jobType: 'FTE',
          status: 'CLOSED',
          publicationStatus: 'PUBLISHED',
          applicationWindowStatus: 'CLOSED_MANUALLY',
          ctcDisclosureStatus: 'DISCLOSED',
          annualCtcInr: '1125000.00',
          stipendDisclosureStatus: 'NOT_SET',
          monthlyStipendInr: null,
          cutoffAt: '2026-01-25T12:30:00.000Z',
          locations: ['New Delhi'],
        },
      ],
      earliestOpenCutoffAt: null,
      isCompleted: true,
      isHistoricalSeason: true,
      version: 2,
      createdAt: '2026-01-05T08:00:00.000Z',
      updatedAt: '2026-01-25T12:30:00.000Z',
    },
  ],
  total: 2,
  seasons: [
    {
      id: 's-26',
      code: '2026-27',
      name: 'Academic Season 2026-27',
      status: 'OPEN',
      startsAt: '2026-07-01T00:00:00.000Z',
      endsAt: '2027-06-30T23:59:59.000Z',
    },
  ],
  coordinators: [
    { userId: 'u-c02', canonicalCode: 'USR-C02', fullName: 'C02 Demo Coordinator', userStatus: 'ACTIVE' },
  ],
  canCreateInSeasons: ['s-26'],
};

const baseDetail: DriveDetailView = {
  id: '11111111-1111-4111-8111-111111111111',
  driveCode: 'DRV-REV-51-UNDISC',
  seasonId: 's-26',
  seasonCode: '2026-27',
  seasonName: 'Academic Season 2026-27',
  seasonStatus: 'OPEN',
  companyName: 'Solstice Systems',
  driveTitle: 'Systems Graduate Hiring',
  companyWebsite: 'https://solstice-demo.invalid',
  companyDescription: 'Embedded & systems company.',
  timelineNotes: null,
  joiningDetails: null,
  additionalInstructions: null,
  allowMultipleRoles: false,
  status: 'DRAFT',
  cancellationReason: null,
  cancelledAt: null,
  cancelledByName: null,
  createdByName: 'C09 Former Coordinator',
  createdByCode: 'USR-C09HIST',
  createdByStatus: 'DEACTIVATED',
  confidentialContactsVisible: false,
  recruiterContactName: null,
  recruiterContactEmail: null,
  recruiterContactPhone: null,
  supportingRefUrl: null,
  isAssigned: false,
  myAssignmentScope: null,
  myAssignmentStatus: null,
  isSelfParticipant: false,
  peerDataHiddenForSelfConflict: false,
  canManage: false,
  canManageDocuments: false,
  canAssignCoordinators: false,
  activeFullCoordinatorCount: 0,
  recruitmentStageSummary: 'PREPARATION',
  roles: [
    {
      id: 'r-u1',
      roleCode: 'ROLE-REV-51-UFTE',
      driveId: '11111111-1111-4111-8111-111111111111',
      seasonId: 's-26',
      title: 'Associate Systems Engineer',
      description: 'Systems engineering role.',
      locations: ['Pune'],
      workMode: 'ONSITE',
      jobType: 'FTE',
      ctcDisclosureStatus: 'UNDISCLOSED',
      annualCtcInr: null,
      stipendDisclosureStatus: 'NOT_SET',
      monthlyStipendInr: null,
      fixedCtcInr: null,
      variableCtcInr: null,
      bonusNotes: null,
      internshipDurationMonths: null,
      ppoDetails: null,
      eligibilitySummaryText: 'B.Tech ECE/CSE',
      displayCriteria: null,
      applicationInstructions: null,
      tentativeProcessSteps: [],
      cutoffAt: '2027-04-05T12:30:00.000Z',
      deadlineRevisionNo: 1,
      status: 'DRAFT',
      publicationStatus: 'DRAFT',
      applicationWindowStatus: 'NOT_PUBLISHED',
      recruitmentStageSummary: 'PREPARATION',
      canReopenByDeadlineExtension: false,
      existingApplicationsCount: 0,
      activeRosterRevisionNo: 0,
      publishedAt: null,
      closedAt: null,
      closeReason: null,
      cancelledAt: null,
      cancellationReason: null,
      requiresManualEligibilityAdvisory: true,
      publishBlockers: ['Recruiter contact details must be recorded by assigned T&P staff before publishing.'],
      version: 1,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T09:00:00.000Z',
    },
  ],
  documents: [
    {
      id: 'doc-1',
      driveId: '11111111-1111-4111-8111-111111111111',
      title: 'Solstice Common JD Packet',
      description: 'Synthetic common PDF brochure.',
      category: 'JD',
      visibility: 'STUDENT_VISIBLE',
      isDriveCommon: true,
      linkedRoleIds: [],
      linkedRoleTitles: [],
      status: 'ACTIVE',
      activeVersionNo: 2,
      archiveReason: null,
      archivedAt: null,
      archivedByName: null,
      createdByName: 'C02 Demo Coordinator',
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      version: 2,
      versions: [
        {
          id: 'ver-2',
          versionNo: 2,
          originalFilename: 'Solstice-JD-v2.pdf',
          mimeType: 'application/pdf',
          byteSize: 2048,
          sha256Hex: 'a'.repeat(64),
          changeReason: 'Updated hiring timeline.',
          uploadedByName: 'C02 Demo Coordinator',
          uploadedByCode: 'USR-C02',
          uploadedByStatus: 'ACTIVE',
          actingRoleContext: 'COORDINATOR',
          uploadedAt: '2026-12-20T10:00:00.000Z',
        },
        {
          id: 'ver-1',
          versionNo: 1,
          originalFilename: 'Solstice-JD-v1.pdf',
          mimeType: 'application/pdf',
          byteSize: 1800,
          sha256Hex: 'b'.repeat(64),
          changeReason: 'Initial upload.',
          uploadedByName: 'C02 Demo Coordinator',
          uploadedByCode: 'USR-C02',
          uploadedByStatus: 'ACTIVE',
          actingRoleContext: 'COORDINATOR',
          uploadedAt: '2026-12-20T09:00:00.000Z',
        },
      ],
    },
  ],
  assignments: [],
  deadlineHistory: {},
  roleRevisions: {},
  activity: [
    {
      id: 'audit-1',
      source: 'AUDIT',
      action: 'DRIVE_CREATED',
      entityType: 'drive',
      entityId: '11111111-1111-4111-8111-111111111111',
      reason: 'Initial drive created.',
      actorName: 'C09 Former Coordinator',
      actorCode: 'USR-C09HIST',
      actorStatus: 'DEACTIVATED',
      actingRoleContext: 'COORDINATOR',
      occurredAt: '2026-12-20T09:00:00.000Z',
      details: {},
    },
  ],
  cancellationNotifications: [],
  version: 1,
  createdAt: '2026-12-20T09:00:00.000Z',
  updatedAt: '2026-12-20T09:00:00.000Z',
};

describe('Task 5.1 Recruitment Directory & Drive Workspace pages', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders LPA/INR compensation formatting, read-only badges, and directory views cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(coordSession);
        if (url.startsWith('/api/drives')) return ok(sampleDirectory);
        return new Response('{}', { status: 404 });
      }),
    );

    render(<DrivesDirectoryPage />);
    expect((await screen.findAllByText('Horizon Labs')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/16\.5 LPA/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/35,000\/month/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Vertex Analytics/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Completed · Archived/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/11\.25 LPA/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Read-Only/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'My Drives' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All Drives' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Completed Drives' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Historical Seasons' })).toBeInTheDocument();
  });

  it('hides confidential contacts for unassigned viewer, flags undisclosed FTE advisory, and preserves inactive staff attribution', async () => {
    const user = userEvent.setup({ delay: null });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(coordSession);
        if (url.startsWith('/api/drives/')) return ok(baseDetail);
        return new Response('{}', { status: 404 });
      }),
    );

    render(<DriveWorkspacePage driveId="11111111-1111-4111-8111-111111111111" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Solstice Systems' })).toBeInTheDocument();
    expect(screen.getAllByText(/Read-Only/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/restricted to assigned coordinators/i).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('tab', { name: /Roles and JDs/i }));
    expect((await screen.findAllByText('Associate Systems Engineer')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/manual eligibility approval/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Solstice Common JD Packet').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /Version history \(2\)/i }));
    expect(screen.getByText(/Solstice-JD-v1\.pdf/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Solstice-JD-v2\.pdf/i).length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole('tab', { name: /Activity History/i }));
    expect((await screen.findAllByText(/C09 Former Coordinator/i)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Inactive/i).length).toBeGreaterThan(0);
  });

  it('renders self-participant conflict banner hiding peer data when dual-role coordinator participates', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(coordSession);
        if (url.startsWith('/api/drives/')) {
          return ok({
            ...baseDetail,
            isAssigned: true,
            myAssignmentScope: 'FULL_COORDINATOR',
            isSelfParticipant: true,
            peerDataHiddenForSelfConflict: true,
            canManage: false,
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<DriveWorkspacePage driveId="11111111-1111-4111-8111-111111111111" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Solstice Systems' })).toBeInTheDocument();
    expect(screen.getByText(/Personal participation restriction/i)).toBeInTheDocument();
  });

  it('clearly separates queued vs dispatched notification counts and allows PDF preview modal', async () => {
    const user = userEvent.setup({ delay: null });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') return ok(coordSession);
        if (url.startsWith('/api/drives/')) {
          return ok({
            ...baseDetail,
            cancellationNotifications: [
              {
                id: 'nb-1',
                businessEventId: 'ev-1',
                eventType: 'DRIVE_CANCELLATION',
                recipientCount: 2,
                inAppCount: 2,
                emailCount: 2,
                status: 'CONFIRMED_ENQUEUED',
                createdAt: '2026-12-20T11:00:00.000Z',
              },
            ],
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<DriveWorkspacePage driveId="11111111-1111-4111-8111-111111111111" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Solstice Systems' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Notifications/i }));
    expect(
      screen.getByText(/2 recipients · 2 in-app published · 2 email queued \(not yet dispatched\) · 0 dispatched/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Roles and JDs/i }));
    await user.click(screen.getByRole('button', { name: /^Preview$/i }));
    expect(await screen.findByText(/Solstice Common JD Packet — Version 2/i)).toBeInTheDocument();
    expect(
      screen.getByTitle(/PDF preview: Solstice Common JD Packet v2/i),
    ).toBeInTheDocument();
  });
});
