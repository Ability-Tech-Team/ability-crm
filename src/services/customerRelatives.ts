import api from '@/src/lib/http';
import { projectScopeParam } from '@/src/lib/projectScope';

/**
 * A relative's link to a unit, as `GET /customers/relatives` lists it
 * (`ability-crm-api/libs/domain/src/customers/customer-shared.service.ts`,
 * `getRelatives`). `id` is the link's id, which the update and status routes
 * take; the person is `relative`, a customer of their own.
 */
export interface UnitRelative {
  id: number;
  relative: {
    id: number;
    customer_name: string;
    id_type: number | null;
    id_number: string | null;
    mobile_number: string | null;
    email: string | null;
    is_male: number | null;
  };
  owner: { id: number; customer_name: string; id_number: string | null } | null;
  relation: string | null;
  unit: { id: number; unit_number: string; sub_project_code: string | null };
  start_date: string | null;
  end_date: string | null;
  /** 1 active; 0 deactivated (no access, kept with their relation). */
  is_active: number;
}

export interface GetRelativesParams {
  /** The relative's name, ID number or mobile, or the unit number. */
  search?: string;
  owner_id?: number;
  unit_id?: number;
  /** The Super Admin's project filter; defaults to the header's project. */
  project_id?: number;
  page?: number;
  limit?: number;
}

export interface GetRelativesResponse {
  relatives: UnitRelative[];
  totalCount: number;
}

interface GetRelativesRaw {
  result?: {
    total_count?: number;
    total_pages?: number;
    relatives?: UnitRelative[];
  } | null;
}

/** `GET /customers/relatives`, a page at a time. */
export async function getRelatives(
  params: GetRelativesParams,
  signal?: AbortSignal,
): Promise<GetRelativesResponse> {
  const search = params.search?.trim();
  const response = await api.get<GetRelativesRaw>('/customers/relatives', {
    params: {
      ...(search ? { search } : {}),
      ...(params.owner_id ? { owner_id: params.owner_id } : {}),
      ...(params.unit_id ? { unit_id: params.unit_id } : {}),
      ...(params.project_id ? { project_id: params.project_id } : {}),
      page: params.page ?? 1,
      limit: params.limit ?? 10,
    },
    signal,
  });
  const result = response.data?.result;
  return {
    relatives: Array.isArray(result?.relatives) ? result.relatives : [],
    totalCount:
      typeof result?.total_count === 'number' ? result.total_count : 0,
  };
}

/** The longest relation the API takes (`UpdateRelativeDto`). */
export const RELATION_MAX_LENGTH = 255;

/**
 * `POST /customers/relatives/update/:id`: the relation the owner gave them.
 * The person's own details are the customer's (Edit on their page).
 */
export async function updateRelative(
  linkId: number,
  body: { relation: string; project_id?: number },
): Promise<void> {
  await api.post(`/customers/relatives/update/${linkId}`, {
    relation: body.relation.trim(),
    ...projectScopeParam(body.project_id),
  });
}

/**
 * `POST /customers/relatives/status/:id`: deactivates (0) or reactivates (1)
 * the relative on the unit. The CRM never deletes a relative. Reactivating
 * answers 409 `RELATIVE_ALREADY_ON_UNIT` when they are on the unit again.
 */
export async function setRelativeStatus(
  linkId: number,
  isActive: 0 | 1,
  projectId?: number,
): Promise<void> {
  await api.post(`/customers/relatives/status/${linkId}`, {
    is_active: isActive,
    ...projectScopeParam(projectId),
  });
}
