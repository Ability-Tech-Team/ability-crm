import type { UnitRelative } from '@/src/services/customerRelatives';

/** The search the table was last loaded with, kept for paging and actions. */
export type RelativesSearch = {
  search?: string;
  /** The Super Admin's project filter (`useProjectFilter`). */
  project_id?: number;
};

export type RelativeRow = UnitRelative;

/** The status a switch asks to set: 0 deactivates, 1 reactivates. */
export type RelativeStatusChange = {
  row: RelativeRow;
  next: 0 | 1;
};
