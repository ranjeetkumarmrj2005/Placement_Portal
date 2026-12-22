import type {
  DriveDetailView,
  RoleEligibilityWorkspaceView,
  RosterRevisionComparisonView,
} from '@placemd/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EligibilityPanel } from './eligibility-panel.js';

function ok(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

const baseDrive: DriveDetailView = {
  id: '11111111-1111-4111-8111-111111111111',
  driveCode: 'DRV-TEST-52A',
  seasonId: 's-26',
  seasonCode: '2026-27',
  seasonName: 'Academic Season 2026-27',
  seasonStatus: 'OPEN',
  companyName: 'Kestrel Robotics',
  driveTitle: 'Campus Hiring 2026-27',
  companyWebsite: null,
  companyDescription: null,
  allowMultipleRoles: true,
  status: 'PUBLISHED',
  cancellationReason: null,
  cancelledAt: null,
  cancelledByName: null,
  recruitmentStageSummary: 'ACCEPTING_APPLICATIONS',
  version: 1,
  timelineNotes: null,
  joiningDetails: null,
  additionalInstructions: null,
  confidentialContactsVisible: true,
  recruiterContactName: null,
  recruiterContactEmail: null,
  recruiterContactPhone: null,
  supportingRefUrl: null,
  isAssigned: true,
  myAssignmentScope: 'FULL_COORDINATOR',
  myAssignmentStatus: 'ACTIVE',
  isSelfParticipant: false,
  peerDataHiddenForSelfConflict: false,
  canManage: true,
  canManageDocuments: true,
  canAssignCoordinators: true,
  activeFullCoordinatorCount: 1,
  createdByName: 'C02 Coordinator',
  createdByCode: 'USR-C02',
  createdByStatus: 'ACTIVE',
  createdAt: '2026-12-20T09:00:00.000Z',
  updatedAt: '2026-12-20T09:00:00.000Z',
  roles: [
    {
      id: 'role-1',
      roleCode: 'ROLE-SYS',
      driveId: '11111111-1111-4111-8111-111111111111',
      seasonId: 's-26',
      title: 'Autonomous Systems Engineer',
      description: '',
      locations: ['Noida'],
      workMode: 'HYBRID',
      jobType: 'FTE',
      status: 'PUBLISHED_OPEN',
      publicationStatus: 'PUBLISHED',
      applicationWindowStatus: 'OPEN',
      recruitmentStageSummary: 'ACCEPTING_APPLICATIONS',
      canReopenByDeadlineExtension: false,
      existingApplicationsCount: 2,
      ctcDisclosureStatus: 'DISCLOSED',
      annualCtcInr: '1800000.00',
      stipendDisclosureStatus: 'NOT_SET',
      monthlyStipendInr: null,
      fixedCtcInr: null,
      variableCtcInr: null,
      bonusNotes: null,
      internshipDurationMonths: null,
      ppoDetails: null,
      eligibilitySummaryText: '',
      displayCriteria: null,
      applicationInstructions: null,
      tentativeProcessSteps: [],
      cutoffAt: '2027-06-15T12:30:00.000Z',
      deadlineRevisionNo: 1,
      activeRosterRevisionNo: 2,
      version: 1,
      publishedAt: '2026-12-20T09:30:00.000Z',
      closedAt: null,
      closeReason: null,
      cancelledAt: null,
      cancellationReason: null,
      publishBlockers: [],
      requiresManualEligibilityAdvisory: false,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T09:00:00.000Z',
    },
    {
      id: 'role-2',
      roleCode: 'ROLE-INT',
      driveId: '11111111-1111-4111-8111-111111111111',
      seasonId: 's-26',
      title: 'Embedded Intern',
      description: '',
      locations: ['Bengaluru'],
      workMode: 'ONSITE',
      jobType: 'INTERNSHIP',
      status: 'DRAFT',
      publicationStatus: 'DRAFT',
      applicationWindowStatus: 'NOT_PUBLISHED',
      recruitmentStageSummary: 'PREPARATION',
      canReopenByDeadlineExtension: false,
      existingApplicationsCount: 0,
      ctcDisclosureStatus: 'NOT_SET',
      annualCtcInr: null,
      stipendDisclosureStatus: 'DISCLOSED',
      monthlyStipendInr: '35000.00',
      fixedCtcInr: null,
      variableCtcInr: null,
      bonusNotes: null,
      internshipDurationMonths: 6,
      ppoDetails: null,
      eligibilitySummaryText: '',
      displayCriteria: null,
      applicationInstructions: null,
      tentativeProcessSteps: [],
      cutoffAt: null,
      deadlineRevisionNo: 0,
      activeRosterRevisionNo: 0,
      version: 1,
      publishedAt: null,
      closedAt: null,
      closeReason: null,
      cancelledAt: null,
      cancellationReason: null,
      publishBlockers: ['Set deadline'],
      requiresManualEligibilityAdvisory: false,
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T09:00:00.000Z',
    },
  ],
  assignments: [],
  documents: [],
  deadlineHistory: {},
  roleRevisions: {},
  cancellationNotifications: [],
  activity: [],
};

const sampleWorkspace: RoleEligibilityWorkspaceView = {
  driveId: baseDrive.id,
  driveRoleId: 'role-1',
  roleCode: 'ROLE-SYS',
  roleTitle: 'Autonomous Systems Engineer',
  seasonId: 's-26',
  seasonCode: '2026-27',
  activeRosterRevisionNo: 2,
  uploadLimits: {
    maxFileBytes: 5 * 1024 * 1024,
    maxZipEntries: 200,
    maxCompressionRatio: 50,
    maxUncompressedBytes: 50 * 1024 * 1024,
    maxDataRows: 10000,
  },
  canManage: true,
  peerDataHiddenForSelfConflict: false,
  isReadOnlyCrossDrive: false,
  counts: {
    eligibleApproved: 3,
    eligibleReadyCount: 2,
    staleSyncReviewCount: 1,
    omittedNeedsReview: 1,
    needsReview: 1,
    ineligibleInternal: 1,
    removedWithReason: 0,
  },
  rosterEntries: [
    {
      id: 're-1',
      rollNumber: '26DEMO001',
      fullName: 'Aarav Demo',
      branch: 'CSE',
      status: 'ELIGIBLE_APPROVED',
      sourceRegisterRev: 1,
      latestRevisionNo: 2,
      flagReason: null,
      staleSyncPending: false,
      staleReasonTypes: [],
      hasExistingApplication: true,
      updatedAt: '2026-12-21T10:00:00.000Z',
    },
    {
      id: 're-2',
      rollNumber: '26DEMO006',
      fullName: 'Kabir Demo',
      branch: 'ECE',
      status: 'NEEDS_REVIEW',
      sourceRegisterRev: 1,
      latestRevisionNo: null,
      flagReason: 'BACKLOG_CHECK',
      staleSyncPending: false,
      staleReasonTypes: [],
      hasExistingApplication: false,
      updatedAt: '2026-12-21T10:00:00.000Z',
    },
    {
      id: 're-3',
      rollNumber: '26DEMO007',
      fullName: 'Riya Demo',
      branch: 'IT',
      status: 'INELIGIBLE_INTERNAL',
      sourceRegisterRev: 1,
      latestRevisionNo: null,
      flagReason: 'OFFER_LIMIT_REVIEW',
      staleSyncPending: false,
      staleReasonTypes: [],
      hasExistingApplication: false,
      updatedAt: '2026-12-21T10:00:00.000Z',
    },
  ],
  totalRosterEntries: 3,
  rosterPage: 1,
  rosterPageSize: 25,
  rosterSortBy: 'rollNumber',
  rosterSortDir: 'asc',
  revisions: [
    {
      id: 'rev-2',
      revisionNo: 2,
      sourceHandoffRunId: 'run-2',
      sourceHandoffRunCode: 'HR-2026-27-R2',
      producer: 'PLACED',
      importMode: 'FULL_REPLACEMENT',
      sourceRevision: 'AllDB-r2',
      sourcePreparedAt: '2026-12-21T09:00:00.000Z',
      academicRegisterRevAtApproval: 1,
      normalizedSetHash: 'hash2',
      approvedCount: 3,
      addedCount: 1,
      omittedFlaggedCount: 1,
      approvedByName: 'C02 Coordinator',
      approvedByCode: 'USR-C02',
      approvedByStatus: 'ACTIVE',
      approvedAt: '2026-12-21T10:00:00.000Z',
    },
  ],
  stagedRuns: [],
};

const sampleCompare: RosterRevisionComparisonView = {
  baseRevisionNo: 1,
  targetRevisionNo: 2,
  addedRolls: ['26DEMO010'],
  explicitlyExcludedRolls: ['26DEMO007'],
  omittedFlaggedRolls: ['26DEMO002'],
  heldForReviewRolls: ['26DEMO006'],
  removedFromSetRolls: ['26DEMO002', '26DEMO006', '26DEMO007'],
  internalClassificationsRedacted: false,
  unchangedCount: 2,
  totalTargetMembers: 2,
  page: 1,
  pageSize: 25,
  targetMembers: [
    { rollNumber: '26DEMO001', fullName: 'Aarav Demo', branch: 'CSE' },
    { rollNumber: '26DEMO010', fullName: 'Rohan Demo', branch: 'ECE' },
  ],
};

describe('EligibilityPanel (Task 5.2a focused review refinements)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses readable institutional labels, expands collapsible Eligibility History, and separates comparison buckets', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/revisions/2/compare')) return ok(sampleCompare);
      return ok(sampleWorkspace);
    });

    render(<EligibilityPanel drive={baseDrive} csrfToken="csrf-1" />);

    expect((await screen.findAllByText('26DEMO001')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Backlog verification required').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Placement offer limit review').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('BACKLOG_CHECK')).not.toBeInTheDocument();
    expect(screen.queryByText('OFFER_LIMIT_REVIEW')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Template \(\.xlsx\)/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/eligibility/template'),
    );

    // Eligibility History starts collapsed cleanly and reveals honest self-reported provenance + Compare
    await user.click(screen.getByRole('button', { name: /Eligibility History/i }));
    expect(await screen.findByText(/Self-reported PlaceD label \(unverified\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Compare/i }));
    await waitFor(() => {
      expect(screen.getByText(/Rev v1 → Rev v2/)).toBeInTheDocument();
    });
    expect(screen.getAllByText('26DEMO010').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('26DEMO002').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('26DEMO007').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('26DEMO006').length).toBeGreaterThanOrEqual(1);
  });

  it('hides peer counts, revision badges, history, and controls for dual-role self-participants (no misleading zeros)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      ok({
        ...sampleWorkspace,
        activeRosterRevisionNo: null,
        canManage: false,
        peerDataHiddenForSelfConflict: true,
        counts: null,
        rosterEntries: [],
        totalRosterEntries: 0,
        revisions: [],
        stagedRuns: [],
      }),
    );

    render(
      <EligibilityPanel
        drive={{
          ...baseDrive,
          canManage: false,
          peerDataHiddenForSelfConflict: true,
          roles: baseDrive.roles.map((r) => ({ ...r, activeRosterRevisionNo: null })),
        }}
        csrfToken="csrf-1"
      />,
    );

    expect(
      await screen.findByText(/Eligibility management restricted while participating/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Active: Rev/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Eligible Approved/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Eligibility History/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Import Excel/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Template \(\.xlsx\)/i })).not.toBeInTheDocument();
    expect(screen.queryByText('26DEMO001')).not.toBeInTheDocument();
  });

  it('uses Import Method and honest self-reported disclaimer in advanced source details', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(ok(sampleWorkspace));

    render(<EligibilityPanel drive={baseDrive} csrfToken="csrf-1" />);
    await screen.findAllByText('26DEMO001');

    await user.click(screen.getByRole('button', { name: /Import Excel/i }));
    expect(await screen.findByLabelText(/Import Method/i)).toBeInTheDocument();
    expect(screen.queryByText(/Import Semantics/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Advanced source details/i }));
    expect(
      screen.getByText(/self-reported and does/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Policy Reference/i)).toBeInTheDocument();
  });

  it('distinguishes historically approved rows needing revalidation (A11) and redacts comparison labels for read-only viewers (A07)', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/revisions/2/compare')) {
        return ok({
          ...sampleCompare,
          explicitlyExcludedRolls: [],
          omittedFlaggedRolls: [],
          heldForReviewRolls: [],
          internalClassificationsRedacted: true,
        });
      }
      return ok({
        ...sampleWorkspace,
        canManage: false,
        isReadOnlyCrossDrive: true,
        counts: { ...sampleWorkspace.counts!, ineligibleInternal: 0, staleSyncReviewCount: 1 },
        rosterEntries: [
          {
            ...sampleWorkspace.rosterEntries[0]!,
            staleSyncPending: true,
            staleReasonTypes: ['ACADEMIC_SYNC'],
            flagReason: 'Academic record updated by RS-1 — review required',
          },
        ],
      });
    });

    render(<EligibilityPanel drive={{ ...baseDrive, canManage: false }} csrfToken="csrf-1" />);
    expect((await screen.findAllByText('Needs Revalidation')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/1 needing revalidation/i)).toBeInTheDocument();
    expect(screen.getAllByText('Academic Register Update').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: /Eligibility History/i }));
    await user.click(screen.getByRole('button', { name: /Compare/i }));
    expect(await screen.findByText(/Left Approved Set \(3\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Explicitly Excluded/i)).not.toBeInTheDocument();
  });
});
