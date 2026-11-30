import api from '@/src/lib/http';

// ─── Types ───────────────────────────────────────────────────

export interface CreateLocationDto {
  en_name: string;
  ar_name: string;
  location_type_id?: number;
  project_id?: number;
  parent_location_id?: number;
  /**
   * A root's sub-project (the project's default one when left out). A child
   * is in its parent's: leave it out (another answers
   * `LOCATION_SUB_PROJECT_MISMATCH`).
   */
  sub_project_id?: number;
  location_code?: string;
  is_deleted?: number;
  is_active?: number;
}

export interface UpdateLocationDto {
  en_name?: string;
  ar_name?: string;
  location_type_id?: number;
  project_id?: number;
  parent_location_id?: number;
  /** Moves a root, and its sub-locations with it, to another sub-project. */
  sub_project_id?: number;
  location_code?: string;
  is_deleted?: number;
  is_active?: number;
}

// ─── API calls ───────────────────────────────────────────────

export async function createLocation(
  payload: CreateLocationDto,
): Promise<void> {
  await api.post('/definitions/locations', {
    locations: [payload],
  });
}

export async function updateLocation(
  id: number,
  payload: UpdateLocationDto,
): Promise<void> {
  await api.post(`/definitions/locations/update/${id}`, payload);
}

export async function deleteLocation(id: number): Promise<void> {
  await api.post(`/definitions/locations/update/${id}`, {
    is_deleted: 1,
  });
}

/**
 * A node of the location tree (`GET /definitions/search/locations`). A tree
 * sits in one sub-project: a root names it, a child is in its parent's.
 * `sub_project_id` is null for a location stored before locations had one,
 * which belongs to the project's default sub-project.
 */
export interface LocationTreeNode {
  id: number;
  name: string;
  en_name?: string;
  ar_name?: string;
  is_active?: number | null;
  location_type_id?: number | null;
  location_code?: string | null;
  parent_location_id?: number | null;
  sub_project_id?: number | null;
  children?: LocationTreeNode[];
}

export interface SearchLocationsParams {
  /** Part of the name; the matches come with their parents and children. */
  name?: string;
  /** One sub-project's tree; the default one's includes locations stored without one. */
  sub_project_id?: number;
}

/** The project's location tree, or one sub-project's. */
export async function getAllLocations(
  params: Omit<SearchLocationsParams, 'name'> = {},
  signal?: AbortSignal,
) {
  return searchLocations(params, signal);
}

export async function searchLocations(
  params: SearchLocationsParams,
  signal?: AbortSignal,
) {
  const name = params.name?.trim();
  const { data } = await api.get<{
    result: LocationTreeNode[];
    success: boolean;
  }>('/definitions/search/locations', {
    params: {
      ...(name ? { name } : {}),
      ...(params.sub_project_id ? { sub_project_id: params.sub_project_id } : {}),
    },
    signal,
  });
  return Array.isArray(data.result) ? data.result : [];
}
