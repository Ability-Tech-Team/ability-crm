import type { SelectOption } from '@/src/components/ui/Select';

/**
 * One project a new user joins (the Super Admin's form). A person is one
 * employee row per project, so each project gets its own role, department,
 * position, employee type, safe, and manager, from that project's lists.
 * Values are the form's strings; `utils.ts` turns them into the API's types.
 */
export type ProjectAssignment = {
  projectId: number;
  role_id: string;
  department_id: string;
  position_id: string;
  employee_type_id: string;
  safe_id: string;
  manager_id: string;
};

export type AssignmentField = Exclude<keyof ProjectAssignment, 'projectId'>;

/** The person's fields, the same in every project. */
export type PersonFields = {
  user_name: string;
  full_name: string;
  email: string;
  phone_number: string;
  is_male: string;
};

/** What is wrong with a project's fields (translated by the page). */
export type AssignmentFieldError = 'required' | 'roleNotInProject';

export type AssignmentErrors = {
  /** No project is chosen. */
  noProject: boolean;
  byProject: Record<number, Partial<Record<AssignmentField, AssignmentFieldError>>>;
};

/** A project's lists for the form. */
export type ProjectLookups = {
  departments: SelectOption[];
  positions: SelectOption[];
  employeeTypes: SelectOption[];
  safes: SelectOption[];
  managers: SelectOption[];
};

export type ProjectLookupState =
  | { status: 'loading' }
  | { status: 'ready'; lookups: ProjectLookups }
  | { status: 'failed' };
