import {
  CSRF_HEADER_NAME,
  type AcknowledgeWriteback,
  type ApiError,
  type CorrectionRequestItem,
  type RegistrationDraftSaveRequest,
  type RegistrationReceipt,
  type ResolveStaleCorrection,
  type ReviewCorrectionDecision,
  type ReviewerCorrectionItem,
  type SeasonRegistrationView,
  type SessionResponse,
  type StudentRecordsView,
  type StudentResumesView,
  type StudentSeasonSummary,
  type SubmitCorrectionRequest,
  type UpdateResumeLinkRequest,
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
};
