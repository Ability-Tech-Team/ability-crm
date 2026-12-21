import api from '@/src/lib/http';
import { projectScopeParam } from '@/src/lib/projectScope';

// ─── Types ───────────────────────────────────────────────────

/**
 * What the community app stored with the request. Its image fields hold raw
 * storage paths, which nothing can open: use the request's own
 * `identification_images` and `national_id_image` instead.
 */
export interface OwnerRelativeRequestPayload {
  email?: string | null;
  phone?: string | null;
  gender?: string | null;
  project?: number | string | null;
  owner_id?: string | number | null;
  relation?: string | null;
  last_name?: string | null;
  unit_code?: string | null;
  first_name?: string | null;
  identification_type?: string | null;
  identification_value?: string | null;
  [key: string]: unknown;
}

/** A file of the request; the API signs `file_path` as a short-lived link. */
export interface OwnerRelativeRequestFile {
  file_path: string | null;
}

export interface OwnerRelativeRequestStatus {
  id: number;
  name: string;
  en_name?: string | null;
  ar_name?: string | null;
}

export interface OwnerRelativeRequestOwner {
  id: number;
  customer_name: string | null;
  customer_code: string | null;
  id_number: string | null;
}

export interface OwnerRelativeRequestUnit {
  id: number;
  unit_number: string | null;
}

export interface OwnerRelativeRequest {
  id: number;
  unit_id: number | null;
  unit_number: string | null;
  project_id: number | null;
  owner_id: number | null;
  relative_identification_id: string | null;
  payload: OwnerRelativeRequestPayload | null;
  national_id_image?: OwnerRelativeRequestFile | null;
  /** The national ID image is also the first of these. */
  identification_images?: OwnerRelativeRequestFile[] | null;
  request_status_id: number | null;
  /** Why the request was rejected; the owner sees it in the community app. */
  reject_reason: string | null;
  /** Request source (`request_from_id`); replaced `from_app`. */
  request_from_id: number | null;
  is_active: number;
  is_deleted: number;
  created_by: string | null;
  updated_by: string | null;
  action_by: string | null;
  created_at: string;
  updated_at: string | null;
  status: OwnerRelativeRequestStatus | null;
  owner: OwnerRelativeRequestOwner | null;
  unit: OwnerRelativeRequestUnit | null;
}

interface GetOwnerRelativeRequestsRaw {
  result?: {
    totalCount?: number;
    totalPages?: number | null;
    requests?: OwnerRelativeRequest[];
  } | null;
  success: boolean;
}

export interface GetOwnerRelativeRequestsResponse {
  requests: OwnerRelativeRequest[];
  totalCount: number;
}

export interface GetOwnerRelativeRequestsParams {
  id?: number;
  owner_id?: number;
  project_id?: number;
  unit_number?: string;
  mobile_number?: string;
  relative_identification_id?: string;
  request_status_id?: number;
  page?: number;
  limit?: number;
}

// ─── API calls ───────────────────────────────────────────────

export async function getOwnerRelativeRequests(
  params: GetOwnerRelativeRequestsParams = {},
  signal?: AbortSignal,
): Promise<GetOwnerRelativeRequestsResponse> {
  const response = await api.get<GetOwnerRelativeRequestsRaw>(
    '/customers/owner-relative-requests',
    {
      params: {
        ...(params.id ? { id: params.id } : {}),
        ...(params.owner_id ? { owner_id: params.owner_id } : {}),
        ...projectScopeParam(params.project_id),
        ...(params.unit_number ? { unit_number: params.unit_number } : {}),
        ...(params.mobile_number
          ? { mobile_number: params.mobile_number }
          : {}),
        ...(params.relative_identification_id
          ? { relative_identification_id: params.relative_identification_id }
          : {}),
        ...(params.request_status_id
          ? { request_status_id: params.request_status_id }
          : {}),
        page: params.page ?? 1,
        limit: params.limit ?? 10,
      },
      signal,
    },
  );

  const requests = Array.isArray(response.data?.result?.requests)
    ? response.data!.result!.requests!
    : [];

  const totalCount =
    typeof response.data?.result?.totalCount === 'number'
      ? response.data.result.totalCount
      : requests.length;

  return { requests, totalCount };
}

// The request's own project goes with each action, so the Super Admin's
// action reaches it whichever project the header shows; the API ignores it
// for everyone else (`writeProjectId`).

export async function acceptOwnerRelativeRequest(
  id: number | string,
  projectId?: number | null,
): Promise<void> {
  await api.post(
    `/customers/owner-relative-requests/${id}/accept`,
    projectScopeParam(projectId),
  );
}

/** The longest reject reason the API takes (`RejectOwnerRelativeRequestDto`). */
export const RELATIVE_REQUEST_REJECT_REASON_MAX_LENGTH = 255;

/**
 * `POST /customers/owner-relative-requests/:id/reject` with the reason, which
 * is stored on the request and sent to the owner in the community app's
 * notification.
 */
export async function rejectOwnerRelativeRequest(
  id: number | string,
  reason: string,
  projectId?: number | null,
): Promise<void> {
  await api.post(`/customers/owner-relative-requests/${id}/reject`, {
    reason: reason.trim(),
    ...projectScopeParam(projectId),
  });
}

export async function revertAcceptOwnerRelativeRequest(
  id: number | string,
  projectId?: number | null,
): Promise<void> {
  await api.post(
    `/customers/owner-relative-requests/${id}/revert-accept`,
    projectScopeParam(projectId),
  );
}
