import type {
  RegisterSyncPreviewView,
  RegisterSyncWorkspaceView,
  SessionResponse,
} from '@placemd/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminRegisterSyncPage } from './admin-register-sync-page.js';

function ok(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

const session: SessionResponse = {
  user: {
    id: 'adm-1',
    canonicalCode: 'USR-ADM01',
    fullName: 'T&P Admin Demo',
    institutionalEmail: 'admin@demo.invalid',
    isSyntheticDemo: true,
  },
  activeRoleContext: 'ADMIN',
  availableRoles: [{ assignmentId: 'g-1', role: 'ADMIN', seasonId: null, canCreateDrives: true }],
  csrfToken: 'a'.repeat(40),
  expiresAt: '2027-01-01T00:00:00.000Z',
  mode: 'demo',
};

const workspace: RegisterSyncWorkspaceView = {
  seasons: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      code: '2026-27',
      name: 'Academic Season 2026-27',
      status: 'OPEN',
      studentCount: 120,
      maxRegisterRevision: 3,
      academicChangeSeq: 4,
      openCorrectionCount: 1,
    },
  ],
  selectedSeason: {
    id: '11111111-1111-4111-8111-111111111111',
    code: '2026-27',
    name: 'Academic Season 2026-27',
    status: 'OPEN',
    studentCount: 120,
    maxRegisterRevision: 3,
    academicChangeSeq: 4,
    openCorrectionCount: 1,
  },
  uploadLimits: {
    maxFileBytes: 5 * 1024 * 1024,
    maxZipEntries: 200,
    maxCompressionRatio: 50,
    maxUncompressedBytes: 50 * 1024 * 1024,
    maxDataRows: 10000,
  },
  batches: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      batchCode: 'RS-2026-27-ABCD1234',
      seasonId: '11111111-1111-4111-8111-111111111111',
      seasonCode: '2026-27',
      sourceFilename: 'sem6-update.xlsx',
      sourceRevision: 'Academic-2026-27-r4',
      academicRegisterRev: 4,
      asOfUtc: '2026-12-22T09:00:00.000Z',
      fileSha256: 'b'.repeat(64),
      expectedBaseRevision: 3,
      status: 'REJECTED',
      staleWarning: false,
      externalSourceRegressed: false,
      staleOverrideApplied: false,
      staleOverrideReason: null,
      staleReasons: [],
      errorSummary: '1 blocking issue must be resolved before confirming this sync.',
      counts: {
        totalRows: 2,
        matchedStudents: 2,
        changedStudents: 1,
        unchangedStudents: 0,
        omittedUntouchedCount: 118,
        blockingErrorCount: 1,
        conflictCount: 1,
        warningCount: 1,
        selfConflictCount: 0,
        totalFieldChanges: 1,
        affectedStudentsWithActiveDrives: 1,
        affectedDrivesCount: 1,
        affectedRolesCount: 1,
      },
      appliedCounts: null,
      stagedByName: 'T&P Admin Demo',
      stagedByCode: 'USR-ADM01',
      confirmedByName: null,
      confirmedAt: null,
      rejectedReason: '1 blocking issue',
      createdAt: '2026-12-22T09:00:00.000Z',
      previewToken: null,
    },
  ],
};

const preview: RegisterSyncPreviewView = {
  batch: workspace.batches[0]!,
  currentSeasonMaxRevision: 3,
  currentSeasonAcademicChangeSeq: 4,
  isStaleRelativeToLiveRegister: false,
  affectedDrivesChanged: false,
  staleRowsSummary: [],
  canConfirm: false,
  confirmBlockers: ['Resolve 1 blocking issue(s) before applying.'],
  selfConflictBlocked: false,
  affectedDrives: [
    {
      driveId: '33333333-3333-4333-8333-333333333333',
      driveCode: 'DRV-KESTREL-51',
      companyName: 'Kestrel Robotics',
      roles: [
        {
          roleId: '44444444-4444-4444-8444-444444444444',
          roleCode: 'ROLE-SYS',
          title: 'Autonomous Systems Engineer',
          status: 'PUBLISHED_OPEN',
          affectedStudentsCount: 1,
        },
      ],
    },
  ],
  totalMatchingEntries: 2,
  page: 1,
  pageSize: 25,
  sortBy: 'rowNumber',
  sortDir: 'asc',
  entries: [
    {
      id: 'e-1',
      rowNumber: 2,
      rawRollNumber: '26DEM0002',
      normalizedRollNumber: '26DEM0002',
      uploadedFullName: 'S02 Demo Student',
      matchedFullName: 'S02 Demo Student',
      matchedBranch: 'CSE',
      programmeType: 'B_TECH',
      validationOutcome: 'CORRECTION_CONFLICT',
      severity: 'BLOCKING_ERROR',
      isBlocking: true,
      hasChanges: true,
      hasCorrectionConflict: true,
      diffs: [
        {
          fieldName: 'semester_cgpa',
          label: 'Semester CGPA (Sem 6)',
          semesterNumber: 6,
          previousDisplay: '8.10 / 10',
          proposedDisplay: '8.45 / 10',
          previousValue: '8.10',
          previousScale: 'CGPA_10',
          proposedValue: '8.45',
          proposedScale: 'CGPA_10',
        },
      ],
      conflictCorrectionIds: ['aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'],
      affectedRolesCount: 1,
      message: 'Conflicts with 1 open individual correction request.',
      reasonCodes: ['OPEN_CORRECTION_CONFLICT'],
    },
  ],
};

describe('AdminRegisterSyncPage (Task 5.2b)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders season context, blank-cell notice, opens preview showing diffs, conflicts, and affected drives', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/session')) return ok(session);
      if (url.includes('/api/admin/register-sync/batches/22222222')) return ok(preview);
      return ok(workspace);
    });

    const user = userEvent.setup();
    render(<AdminRegisterSyncPage />);

    expect(await screen.findByText(/Start a verified academic register update/i)).toBeTruthy();
    expect(screen.getByText(/Blank cells keep existing values/i)).toBeTruthy();
    expect(screen.getByText(/1 open correction request/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Inspect' }));

    await waitFor(() => {
      expect(screen.getByText(/Individual correction conflicts detected/i)).toBeTruthy();
      expect(screen.getByText('Kestrel Robotics')).toBeTruthy();
      expect(screen.getAllByText('8.10 / 10').length).toBeGreaterThan(0);
      expect(screen.getAllByText('8.45 / 10').length).toBeGreaterThan(0);
    });
  });

  it('denies non-admin sessions cleanly without showing upload actions', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      ok({ ...session, activeRoleContext: 'COORDINATOR' }),
    );
    render(<AdminRegisterSyncPage />);
    expect(
      await screen.findByText(/Bulk Academic Register Sync requires an active Administrator session/i),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Upload Workbook/i })).toBeNull();
  });

  it('ignores out-of-order delayed preview responses and binds UI to the latest selection (A18)', async () => {
    const b1 = '22222222-2222-4222-8222-222222222222';
    const b2 = '55555555-5555-4555-8555-555555555555';
    let resolveSlow!: (res: Response) => void;
    const slowPromise = new Promise<Response>((r) => { resolveSlow = r; });

    const ws2: RegisterSyncWorkspaceView = {
      ...workspace,
      batches: [
        { ...workspace.batches[0]!, id: b1, batchCode: 'RS-OLD-1111' },
        { ...workspace.batches[0]!, id: b2, batchCode: 'RS-NEW-2222', sourceFilename: 'newer.xlsx' },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/session')) return ok(session);
      if (url.includes(`/batches/${b1}/preview`)) return slowPromise;
      if (url.includes(`/batches/${b2}/preview`)) {
        return ok({ ...preview, batch: ws2.batches[1]! });
      }
      return ok(ws2);
    });

    const user = userEvent.setup();
    render(<AdminRegisterSyncPage />);
    const inspectButtons = await screen.findAllByRole('button', { name: 'Inspect' });
    await user.click(inspectButtons[0]!); // starts slow RS-OLD-1111 request
    await user.click(inspectButtons[1]!); // resolves fast RS-NEW-2222 request

    expect(await screen.findByText(/Sync Preview — newer\.xlsx/i)).toBeTruthy();

    // Now resolve the stale older request — UI MUST stay on newer.xlsx!
    resolveSlow(ok({ ...preview, batch: ws2.batches[0]! }));
    await waitFor(() => {
      expect(screen.getByText(/Sync Preview — newer\.xlsx/i)).toBeTruthy();
      expect(screen.queryByText(/Sync Preview — sem6-update\.xlsx/i)).toBeNull();
    });
  });
});
