import {
  CSRF_HEADER_NAME,
  type AcknowledgeWriteback,
  type ApiError,
  type ArchiveDriveDocumentRequest,
  type AssignCoordinatorRequest,
  type CancellationImpactSummary,
  type CancelDriveOrRoleRequest,
  type ChangeDriveRoleDeadlineRequest,
  type CloseDriveRoleRequest,
  type ConfirmEligibilityRunRequest,
  type CorrectionRequestItem,
  type CreateDriveRequest,
  type CreateDriveRoleRequest,
  type DiscardEligibilityRunRequest,
  type DriveDetailView,
  type DriveDirectoryResponse,
  type EligibilityRunPreviewView,
  type ListDrivesQuery,
  type PreviewFilter,
  type PublishDriveRoleRequest,
  type RegistrationDraftSaveRequest,
  type RegistrationReceipt,
  type ReplaceDriveDocumentMeta,
  type ResolveStaleCorrection,
  type ReviewCorrectionDecision,
  type ReviewerCorrectionItem,
  type RevokeDriveAssignmentRequest,
  type RoleEligibilityWorkspaceView,
  type RosterRevisionComparisonView,
  type SeasonRegistrationView,
  type SessionResponse,
  type SetCommonDeadlineRequest,
  type StaffOptionsResponse,
  type StageEligibilityMeta,
  type StudentRecordsView,
  type StudentResumesView,
  type StudentSeasonSummary,
  type SubmitCorrectionRequest,
  type CancelRegisterSyncRequest,
  type ConfirmRegisterSyncRequest,
  type RegisterSyncBatchSummaryView,
  type RegisterSyncPreviewFilter,
  type RegisterSyncPreviewView,
  type RegisterSyncSortField,
  type RegisterSyncWorkspaceView,
  type StageRegisterSyncMeta,
  type UpdateDriveDocumentRequest,
  type UpdateDriveRequest,
  type UpdateDriveRoleRequest,
  type UpdateResumeLinkRequest,
  type UploadDriveDocumentMeta,
} from '@placemd/contracts';
import { getClientAuthEpoch, StaleAuthResponseError } from './auth-sync.js';

export { StaleAuthResponseError };

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(status: number, body: Partial<ApiError>) {
    super(body.message || 'Unable to complete the request.');
    this.name = 'ApiClientError';
    this.status = status;
    this.code = body.code || `HTTP_${status}`;
    this.requestId = body.requestId;
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  csrfToken?: string,
  guardEpoch = true,
): Promise<T> {
  const startEpoch = getClientAuthEpoch();
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (csrfToken) {
    headers.set(CSRF_HEADER_NAME, csrfToken);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  if (guardEpoch && getClientAuthEpoch() !== startEpoch) {
    throw new StaleAuthResponseError();
  }

  if (!res.ok) {
    let errBody: Partial<ApiError> = {};
    try {
      errBody = (await res.json()) as Partial<ApiError>;
    } catch {
      // Fallback to generic HTTP status message
    }
    if (guardEpoch && getClientAuthEpoch() !== startEpoch) {
      throw new StaleAuthResponseError();
    }
    throw new ApiClientError(res.status, errBody);
  }

  const data = (await res.json()) as T;
  if (guardEpoch && getClientAuthEpoch() !== startEpoch) {
    throw new StaleAuthResponseError();
  }
  return data;
}

export const portalApi = {
  getSession(): Promise<SessionResponse> {
    return requestJson<SessionResponse>('/api/auth/session');
  },

  logout(csrfToken: string): Promise<{ loggedOut: true }> {
    return requestJson<{ loggedOut: true }>(
      '/api/auth/logout',
      { method: 'POST' },
      csrfToken,
      false,
    );
  },

  listStudentSeasons(): Promise<StudentSeasonSummary[]> {
    return requestJson<StudentSeasonSummary[]>('/api/registrations/seasons');
  },

  getSeasonRegistration(seasonId: string): Promise<SeasonRegistrationView> {
    return requestJson<SeasonRegistrationView>(
      `/api/registrations/seasons/${encodeURIComponent(seasonId)}`,
    );
  },

  saveRegistrationDraft(
    seasonId: string,
    payload: RegistrationDraftSaveRequest,
    csrfToken: string,
  ): Promise<SeasonRegistrationView> {
    return requestJson<SeasonRegistrationView>(
      `/api/registrations/seasons/${encodeURIComponent(seasonId)}/draft`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      csrfToken,
    );
  },

  submitSeasonRegistration(
    seasonId: string,
    payload: {
      expectedVersion: number;
      idempotencyKey: string;
      personalEmail: string;
      contactNumber: string;
      permanentAddress: string | null;
      currentResumeUrl: string | null;
      confirmedAccurate: true;
    },
    csrfToken: string,
  ): Promise<RegistrationReceipt> {
    return requestJson<RegistrationReceipt>(
      `/api/registrations/seasons/${encodeURIComponent(seasonId)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      csrfToken,
    );
  },

  getStudentRecords(seasonId: string): Promise<StudentRecordsView> {
    return requestJson<StudentRecordsView>(
      `/api/records/seasons/${encodeURIComponent(seasonId)}/me`,
    );
  },

  submitCorrection(
    seasonId: string,
    payload: SubmitCorrectionRequest,
    csrfToken: string,
  ): Promise<{ item: CorrectionRequestItem; idempotentReplay: boolean }> {
    return requestJson<{ item: CorrectionRequestItem; idempotentReplay: boolean }>(
      `/api/records/seasons/${encodeURIComponent(seasonId)}/corrections`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      csrfToken,
    );
  },

  listReviewCorrections(params?: {
    seasonId?: string;
    status?: string;
  }): Promise<ReviewerCorrectionItem[]> {
    const qs = new URLSearchParams();
    if (params?.seasonId) qs.set('seasonId', params.seasonId);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<ReviewerCorrectionItem[]>(`/api/records/review/corrections${suffix}`);
  },

  decideCorrection(
    correctionId: string,
    payload: ReviewCorrectionDecision,
    csrfToken: string,
  ): Promise<ReviewerCorrectionItem> {
    return requestJson<ReviewerCorrectionItem>(
      `/api/records/review/corrections/${encodeURIComponent(correctionId)}/decision`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      csrfToken,
    );
  },

  acknowledgeWriteback(
    correctionId: string,
    payload: AcknowledgeWriteback,
    csrfToken: string,
  ): Promise<{ item: ReviewerCorrectionItem; idempotentReplay: boolean }> {
    return requestJson<{ item: ReviewerCorrectionItem; idempotentReplay: boolean }>(
      `/api/records/review/corrections/${encodeURIComponent(correctionId)}/acknowledge`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      csrfToken,
    );
  },

  resolveStaleCorrection(
    correctionId: string,
    payload: ResolveStaleCorrection,
    csrfToken: string,
  ): Promise<{ closedItem: ReviewerCorrectionItem; replacementItem: ReviewerCorrectionItem | null }> {
    return requestJson<{
      closedItem: ReviewerCorrectionItem;
      replacementItem: ReviewerCorrectionItem | null;
    }>(
      `/api/records/review/corrections/${encodeURIComponent(correctionId)}/resolve-stale`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      csrfToken,
    );
  },

  getStudentResumes(seasonId: string): Promise<StudentResumesView> {
    return requestJson<StudentResumesView>(
      `/api/resumes/seasons/${encodeURIComponent(seasonId)}/me`,
    );
  },

  updateStudentResume(
    seasonId: string,
    payload: UpdateResumeLinkRequest,
    csrfToken: string,
  ): Promise<{ view: StudentResumesView; idempotentReplay: boolean }> {
    return requestJson<{ view: StudentResumesView; idempotentReplay: boolean }>(
      `/api/resumes/seasons/${encodeURIComponent(seasonId)}/me`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      csrfToken,
    );
  },

  listDrives(params: Partial<ListDrivesQuery> = {}): Promise<DriveDirectoryResponse> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<DriveDirectoryResponse>(`/api/drives${suffix}`);
  },

  getStaffOptions(): Promise<StaffOptionsResponse> {
    return requestJson<StaffOptionsResponse>('/api/drives/staff-options');
  },

  getDriveDetail(driveId: string): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(`/api/drives/${encodeURIComponent(driveId)}`);
  },

  createDrive(
    payload: CreateDriveRequest,
    csrfToken: string,
  ): Promise<{ drive: DriveDetailView; idempotentReplay: boolean }> {
    return requestJson<{ drive: DriveDetailView; idempotentReplay: boolean }>(
      '/api/drives',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  updateDrive(
    driveId: string,
    payload: UpdateDriveRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  createDriveRole(
    driveId: string,
    payload: CreateDriveRoleRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  updateDriveRole(
    driveId: string,
    roleId: string,
    payload: UpdateDriveRoleRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  publishDriveRole(
    driveId: string,
    roleId: string,
    payload: PublishDriveRoleRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/publish`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  changeDriveRoleDeadline(
    driveId: string,
    roleId: string,
    payload: ChangeDriveRoleDeadlineRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/deadline`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  closeDriveRole(
    driveId: string,
    roleId: string,
    payload: CloseDriveRoleRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/close`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  getDriveCancellationImpact(driveId: string): Promise<CancellationImpactSummary> {
    return requestJson<CancellationImpactSummary>(
      `/api/drives/${encodeURIComponent(driveId)}/cancellation-impact`,
    );
  },

  getRoleCancellationImpact(
    driveId: string,
    roleId: string,
  ): Promise<CancellationImpactSummary> {
    return requestJson<CancellationImpactSummary>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/cancellation-impact`,
    );
  },

  cancelDrive(
    driveId: string,
    payload: CancelDriveOrRoleRequest,
    csrfToken: string,
  ): Promise<{ drive: DriveDetailView; impact: CancellationImpactSummary }> {
    return requestJson<{ drive: DriveDetailView; impact: CancellationImpactSummary }>(
      `/api/drives/${encodeURIComponent(driveId)}/cancel`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  cancelDriveRole(
    driveId: string,
    roleId: string,
    payload: CancelDriveOrRoleRequest,
    csrfToken: string,
  ): Promise<{ drive: DriveDetailView; impact: CancellationImpactSummary }> {
    return requestJson<{ drive: DriveDetailView; impact: CancellationImpactSummary }>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/cancel`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  assignDriveCoordinator(
    driveId: string,
    payload: AssignCoordinatorRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/assignments`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  revokeDriveAssignment(
    driveId: string,
    assignmentId: string,
    payload: RevokeDriveAssignmentRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/assignments/${encodeURIComponent(assignmentId)}/revoke`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  setCommonDriveDeadline(
    driveId: string,
    payload: SetCommonDeadlineRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/deadline/common`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  async uploadDriveDocument(
    driveId: string,
    meta: UploadDriveDocumentMeta,
    file: File,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    const startEpoch = getClientAuthEpoch();
    const res = await fetch(`/api/drives/${encodeURIComponent(driveId)}/documents`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/pdf',
        'X-Document-Meta': encodeURIComponent(JSON.stringify(meta)),
        [CSRF_HEADER_NAME]: csrfToken,
      },
      body: file,
    });
    if (getClientAuthEpoch() !== startEpoch) {
      throw new StaleAuthResponseError();
    }
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as unknown) : {};
    if (!res.ok) {
      throw new ApiClientError(res.status, parsed as Partial<ApiError>);
    }
    return parsed as DriveDetailView;
  },

  async replaceDriveDocument(
    driveId: string,
    documentId: string,
    meta: ReplaceDriveDocumentMeta,
    file: File,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    const startEpoch = getClientAuthEpoch();
    const res = await fetch(
      `/api/drives/${encodeURIComponent(driveId)}/documents/${encodeURIComponent(documentId)}/replace`,
      {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/pdf',
          'X-Document-Meta': encodeURIComponent(JSON.stringify(meta)),
          [CSRF_HEADER_NAME]: csrfToken,
        },
        body: file,
      },
    );
    if (getClientAuthEpoch() !== startEpoch) {
      throw new StaleAuthResponseError();
    }
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as unknown) : {};
    if (!res.ok) {
      throw new ApiClientError(res.status, parsed as Partial<ApiError>);
    }
    return parsed as DriveDetailView;
  },

  updateDriveDocument(
    driveId: string,
    documentId: string,
    payload: UpdateDriveDocumentRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/documents/${encodeURIComponent(documentId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  archiveDriveDocument(
    driveId: string,
    documentId: string,
    payload: ArchiveDriveDocumentRequest,
    csrfToken: string,
  ): Promise<DriveDetailView> {
    return requestJson<DriveDetailView>(
      `/api/drives/${encodeURIComponent(driveId)}/documents/${encodeURIComponent(documentId)}/archive`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  getDriveDocumentPreviewUrl(driveId: string, documentId: string, versionNo: number): string {
    return `/api/drives/${encodeURIComponent(driveId)}/documents/${encodeURIComponent(documentId)}/versions/${versionNo}/preview`;
  },

  getDriveDocumentDownloadUrl(driveId: string, documentId: string, versionNo: number): string {
    return `/api/drives/${encodeURIComponent(driveId)}/documents/${encodeURIComponent(documentId)}/versions/${versionNo}/download`;
  },

  /* -------------------- Task 5.2a Eligibility Import -------------------- */

  getEligibilityWorkspace(
    driveId: string,
    roleId: string,
    params: {
      search?: string;
      status?: string;
      sortBy?: 'rollNumber' | 'fullName' | 'branch' | 'status' | 'updatedAt';
      sortDir?: 'asc' | 'desc';
      page?: number;
      pageSize?: number;
    } = {},
  ): Promise<RoleEligibilityWorkspaceView> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    const q = qs.toString();
    return requestJson<RoleEligibilityWorkspaceView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility${q ? `?${q}` : ''}`,
    );
  },

  getEligibilityTemplateUrl(driveId: string, roleId: string): string {
    return `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility/template`;
  },

  getEligibilityReportUrl(driveId: string, roleId: string, runId: string): string {
    return `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility/runs/${encodeURIComponent(runId)}/report`;
  },

  async stageEligibilityImport(
    driveId: string,
    roleId: string,
    meta: StageEligibilityMeta,
    file: File,
    csrfToken: string,
  ): Promise<EligibilityRunPreviewView> {
    const startEpoch = getClientAuthEpoch();
    const res = await fetch(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility/runs/stage`,
      {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'X-Eligibility-Meta': encodeURIComponent(JSON.stringify(meta)),
          [CSRF_HEADER_NAME]: csrfToken,
        },
        body: file,
      },
    );
    if (getClientAuthEpoch() !== startEpoch) {
      throw new StaleAuthResponseError();
    }
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as unknown) : {};
    if (!res.ok) {
      throw new ApiClientError(res.status, parsed as Partial<ApiError>);
    }
    return parsed as EligibilityRunPreviewView;
  },

  getEligibilityRunPreview(
    driveId: string,
    roleId: string,
    runId: string,
    params: { filter?: PreviewFilter; search?: string; page?: number; pageSize?: number } = {},
  ): Promise<EligibilityRunPreviewView> {
    const qs = new URLSearchParams();
    if (params.filter) qs.set('filter', params.filter);
    if (params.search) qs.set('search', params.search);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    const q = qs.toString();
    return requestJson<EligibilityRunPreviewView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility/runs/${encodeURIComponent(runId)}/preview${q ? `?${q}` : ''}`,
    );
  },

  confirmEligibilityRun(
    driveId: string,
    roleId: string,
    runId: string,
    payload: ConfirmEligibilityRunRequest,
    csrfToken: string,
  ): Promise<{
    workspace: RoleEligibilityWorkspaceView;
    revisionNo: number;
    idempotentReplay: boolean;
  }> {
    return requestJson(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility/runs/${encodeURIComponent(runId)}/confirm`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  discardEligibilityRun(
    driveId: string,
    roleId: string,
    runId: string,
    payload: DiscardEligibilityRunRequest,
    csrfToken: string,
  ): Promise<RoleEligibilityWorkspaceView> {
    return requestJson(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility/runs/${encodeURIComponent(runId)}/discard`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  compareRosterRevisions(
    driveId: string,
    roleId: string,
    targetRevNo: number,
    opts: { baseRevNo?: number; search?: string; page?: number; pageSize?: number } = {},
  ): Promise<RosterRevisionComparisonView> {
    const qs = new URLSearchParams();
    if (opts.baseRevNo) qs.set('base', String(opts.baseRevNo));
    if (opts.search) qs.set('search', opts.search);
    if (opts.page) qs.set('page', String(opts.page));
    if (opts.pageSize) qs.set('pageSize', String(opts.pageSize));
    const q = qs.toString();
    return requestJson<RosterRevisionComparisonView>(
      `/api/drives/${encodeURIComponent(driveId)}/roles/${encodeURIComponent(roleId)}/eligibility/revisions/${targetRevNo}/compare${q ? `?${q}` : ''}`,
    );
  },

  /* ------------------------------------------------------------------------ */
  /* Task 5.2b — Bulk Verified Academic Register Sync (Admin Only)            */
  /* ------------------------------------------------------------------------ */

  getRegisterSyncWorkspace(seasonId?: string): Promise<RegisterSyncWorkspaceView> {
    const q = seasonId ? `?seasonId=${encodeURIComponent(seasonId)}` : '';
    return requestJson<RegisterSyncWorkspaceView>(`/api/admin/register-sync${q}`);
  },

  getRegisterSyncTemplateUrl(seasonId: string): string {
    return `/api/admin/register-sync/template?seasonId=${encodeURIComponent(seasonId)}`;
  },

  getRegisterSyncReportUrl(batchId: string): string {
    return `/api/admin/register-sync/batches/${encodeURIComponent(batchId)}/report`;
  },

  async stageRegisterSyncBatch(
    meta: StageRegisterSyncMeta,
    file: File,
    csrfToken: string,
  ): Promise<RegisterSyncPreviewView> {
    const startEpoch = getClientAuthEpoch();
    const res = await fetch('/api/admin/register-sync/batches/stage', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'X-Register-Sync-Meta': encodeURIComponent(JSON.stringify(meta)),
        [CSRF_HEADER_NAME]: csrfToken,
      },
      body: file,
    });
    if (getClientAuthEpoch() !== startEpoch) {
      throw new StaleAuthResponseError();
    }
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as unknown) : {};
    if (!res.ok) {
      throw new ApiClientError(res.status, parsed as Partial<ApiError>);
    }
    return parsed as RegisterSyncPreviewView;
  },

  getRegisterSyncPreview(
    batchId: string,
    params: {
      filter?: RegisterSyncPreviewFilter;
      search?: string;
      sortBy?: RegisterSyncSortField;
      sortDir?: 'asc' | 'desc';
      page?: number;
      pageSize?: number;
    } = {},
  ): Promise<RegisterSyncPreviewView> {
    const qs = new URLSearchParams();
    if (params.filter) qs.set('filter', params.filter);
    if (params.search) qs.set('search', params.search);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    const q = qs.toString();
    return requestJson<RegisterSyncPreviewView>(
      `/api/admin/register-sync/batches/${encodeURIComponent(batchId)}/preview${q ? `?${q}` : ''}`,
    );
  },

  confirmRegisterSyncBatch(
    batchId: string,
    payload: ConfirmRegisterSyncRequest,
    csrfToken: string,
  ): Promise<{
    workspace: RegisterSyncWorkspaceView;
    batch: RegisterSyncBatchSummaryView;
    idempotentReplay: boolean;
  }> {
    return requestJson(
      `/api/admin/register-sync/batches/${encodeURIComponent(batchId)}/confirm`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },

  cancelRegisterSyncBatch(
    batchId: string,
    payload: CancelRegisterSyncRequest,
    csrfToken: string,
  ): Promise<RegisterSyncWorkspaceView> {
    return requestJson(
      `/api/admin/register-sync/batches/${encodeURIComponent(batchId)}/cancel`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken,
    );
  },
};
