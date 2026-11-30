import type { SelectOption } from '@/src/components/ui/Select';
import type { CreateEmployeeDto, Employee } from '@/src/services/employees';
import type { RoleItem } from '@/src/services/roles';
import type { DropdownOption } from '@/src/types/dropdowns';
import type {
  AssignmentErrors,
  AssignmentField,
  PersonFields,
  ProjectAssignment,
  ProjectLookups,
} from './types';

/** Required in every project; the safe and the manager are optional. */
const REQUIRED_FIELDS: readonly AssignmentField[] = [
  'role_id',
  'department_id',
  'position_id',
  'employee_type_id',
];

export function toSelectOptions(items?: DropdownOption[]): SelectOption[] {
  return (items ?? []).map((item) => ({
    value: String(item.id),
    label: item.name,
  }));
}

/** Active users who can be a manager, without the user being edited. */
export function toManagerOptions(
  employees: Employee[],
  excludeId?: string | null,
): SelectOption[] {
  return employees
    .filter((e) => e.is_deleted !== 1 && e.is_locked !== 1 && e.id !== excludeId)
    .map((e) => ({
      value: e.id,
      label: e.full_name || e.user_name || e.email,
    }));
}

export function toProjectLookups(
  dropdowns: {
    departments?: DropdownOption[];
    positions?: DropdownOption[];
    employee_types?: DropdownOption[];
    safes?: DropdownOption[];
  },
  employees: Employee[],
): ProjectLookups {
  return {
    departments: toSelectOptions(dropdowns.departments),
    positions: toSelectOptions(dropdowns.positions),
    employeeTypes: toSelectOptions(dropdowns.employee_types),
    safes: toSelectOptions(dropdowns.safes),
    managers: toManagerOptions(employees),
  };
}

/** A project's roles; a role without a project is offered everywhere, as before. */
export function rolesOfProject(
  roles: RoleItem[],
  projectId: number,
): SelectOption[] {
  return roles
    .filter(
      (role) => role.project_id == null || Number(role.project_id) === projectId,
    )
    .map((role) => ({ value: role.id, label: role.name }));
}

export function emptyAssignment(projectId: number): ProjectAssignment {
  return {
    projectId,
    role_id: '',
    department_id: '',
    position_id: '',
    employee_type_id: '',
    safe_id: '',
    manager_id: '',
  };
}

/**
 * The chosen projects' problems, or null when they can be sent: at least one
 * project, the required fields, and each role in its own project
 * (`400 ROLE_NOT_IN_PROJECT` otherwise).
 */
export function validateAssignments(
  assignments: ProjectAssignment[],
  roleProjectById: ReadonlyMap<string, number | null | undefined>,
): AssignmentErrors | null {
  const errors: AssignmentErrors = {
    noProject: assignments.length === 0,
    byProject: {},
  };

  for (const assignment of assignments) {
    const fieldErrors: AssignmentErrors['byProject'][number] = {};
    for (const field of REQUIRED_FIELDS) {
      if (!assignment[field]) fieldErrors[field] = 'required';
    }
    const roleProjectId = roleProjectById.get(assignment.role_id);
    if (
      assignment.role_id &&
      roleProjectId != null &&
      Number(roleProjectId) !== assignment.projectId
    ) {
      fieldErrors.role_id = 'roleNotInProject';
    }
    if (Object.keys(fieldErrors).length > 0) {
      errors.byProject[assignment.projectId] = fieldErrors;
    }
  }

  return errors.noProject || Object.keys(errors.byProject).length > 0
    ? errors
    : null;
}

/** `POST /employees` for one project: the person's fields with that project's. */
export function buildCreatePayload(
  person: PersonFields,
  assignment: ProjectAssignment,
): CreateEmployeeDto & { project_id: number } {
  return {
    user_name: person.user_name,
    full_name: person.full_name,
    email: person.email,
    phone_number: person.phone_number,
    is_male: Number(person.is_male),
    role_id: assignment.role_id,
    department_id: Number(assignment.department_id),
    position_id: Number(assignment.position_id),
    employee_type_id: Number(assignment.employee_type_id),
    ...(assignment.safe_id ? { safe_id: Number(assignment.safe_id) } : {}),
    ...(assignment.manager_id ? { manager_id: assignment.manager_id } : {}),
    project_id: assignment.projectId,
  };
}
