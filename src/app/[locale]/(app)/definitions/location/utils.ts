import type { LocationDropdownOption } from '@/src/types/dropdowns';
import type { FlatLocationRow, LocationPayload } from './types';

export function flattenLocationRows(
  locations: LocationDropdownOption[],
  expanded: Set<number>,
): FlatLocationRow[] {
  const rows: FlatLocationRow[] = [];

  for (const root of locations) {
    rows.push({ ...root, _isChild: false, _parentId: null });

    if (expanded.has(root.id) && root.children?.length) {
      for (const child of root.children) {
        rows.push({ ...child, _isChild: true, _parentId: root.id });
      }
    }
  }

  return rows;
}

/**
 * The create or update body. Only a root names its sub-project: a
 * sub-location is in its parent's, and the API refuses another
 * (`LOCATION_SUB_PROJECT_MISMATCH`).
 */
export function buildLocationPayload(
  values: Record<string, string>,
  { isRoot = false }: { isRoot?: boolean } = {},
): LocationPayload {
  const subProjectId = Number(values.sub_project_id);
  return {
    en_name: values.en_name,
    ar_name: values.ar_name,
    ...(values.location_type_id
      ? { location_type_id: Number(values.location_type_id) }
      : {}),
    ...(values.location_code ? { location_code: values.location_code } : {}),
    ...(values.is_active ? { is_active: Number(values.is_active) } : {}),
    ...(isRoot && Number.isInteger(subProjectId) && subProjectId > 0
      ? { sub_project_id: subProjectId }
      : {}),
  };
}

/**
 * The form's values. A new root starts in `newSubProjectId` (the sub-project
 * the list shows), an edited one in its own.
 */
export function getLocationInitialValues(
  editTarget: LocationDropdownOption | null,
  newSubProjectId = '',
): Record<string, string> {
  if (!editTarget) {
    return {
      en_name: '',
      ar_name: '',
      location_type_id: '',
      location_code: '',
      is_active: '1',
      sub_project_id: newSubProjectId,
    };
  }

  return {
    sub_project_id: editTarget.sub_project_id
      ? String(editTarget.sub_project_id)
      : '',
    en_name: editTarget.en_name ?? editTarget.name,
    ar_name: editTarget.ar_name ?? editTarget.name,
    location_type_id: editTarget.location_type_id
      ? String(editTarget.location_type_id)
      : '',
    location_code: editTarget.location_code ?? '',
    is_active: String(editTarget.is_active ?? 1),
  };
}
