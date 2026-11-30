import { projectFilterParam } from '@/src/lib/projectFilter';
import type { RelativesSearchForm } from './schema';
import type { RelativeRow, RelativesSearch } from './types';

/** The list's query from the search form; a blank search lists every relative. */
export function buildRelativesSearch(form: RelativesSearchForm): RelativesSearch {
  const search = form.search?.trim();
  const projectId = projectFilterParam(form.project_id);
  return {
    ...(search ? { search } : {}),
    ...(projectId ? { project_id: projectId } : {}),
  };
}

/** The relation the API takes: trimmed, or null when blank. */
export function relationValue(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed ? trimmed : null;
}

/** A row's switch asks for the other status. */
export function nextStatus(row: Pick<RelativeRow, 'is_active'>): 0 | 1 {
  return row.is_active === 1 ? 0 : 1;
}
