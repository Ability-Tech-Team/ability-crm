import { describe, expect, it } from 'vitest';
import type { Employee } from '@/src/services/employees';
import type { RoleItem } from '@/src/services/roles';
import type { ProjectAssignment } from './types';
import {
  buildCreatePayload,
  emptyAssignment,
  rolesOfProject,
  toManagerOptions,
  validateAssignments,
} from './utils';

const person = {
  user_name: 'mona',
  full_name: 'Mona Adel',
  email: 'mona@example.test',
  phone_number: '01012345678',
  is_male: '0',
};

const filled = (projectId: number, roleId: string): ProjectAssignment => ({
  projectId,
  role_id: roleId,
  department_id: '3',
  position_id: '4',
  employee_type_id: '5',
  safe_id: '',
  manager_id: '',
});

const roleProjects = new Map<string, number | null>([
  ['role-2', 2],
  ['role-4', 4],
  ['role-any', null],
]);

describe('the user payload for one project', () => {
  it('sends the person with that project and its lookups as numbers', () => {
    expect(buildCreatePayload(person, filled(4, 'role-4'))).toEqual({
      user_name: 'mona',
      full_name: 'Mona Adel',
      email: 'mona@example.test',
      phone_number: '01012345678',
      is_male: 0,
      role_id: 'role-4',
      department_id: 3,
      position_id: 4,
      employee_type_id: 5,
      project_id: 4,
    });
  });

  it('adds the safe and the manager only when chosen', () => {
    const payload = buildCreatePayload(person, {
      ...filled(2, 'role-2'),
      safe_id: '9',
      manager_id: 'manager-uuid',
    });
    expect(payload.safe_id).toBe(9);
    expect(payload.manager_id).toBe('manager-uuid');
  });
});

describe('the chosen projects', () => {
  it('pass with every required field and each role in its project', () => {
    expect(
      validateAssignments(
        [filled(2, 'role-2'), filled(4, 'role-4'), filled(4, 'role-any')],
        roleProjects,
      ),
    ).toBeNull();
  });

  it('need at least one project', () => {
    expect(validateAssignments([], roleProjects)).toEqual({
      noProject: true,
      byProject: {},
    });
  });

  it('name the missing fields of each project, not the optional ones', () => {
    expect(
      validateAssignments([filled(2, 'role-2'), emptyAssignment(4)], roleProjects),
    ).toEqual({
      noProject: false,
      byProject: {
        4: {
          role_id: 'required',
          department_id: 'required',
          position_id: 'required',
          employee_type_id: 'required',
        },
      },
    });
  });

  it("refuse another project's role", () => {
    expect(
      validateAssignments([filled(2, 'role-4')], roleProjects)?.byProject[2],
    ).toEqual({ role_id: 'roleNotInProject' });
  });
});

describe("a project's options", () => {
  it("lists that project's roles and the roles without a project", () => {
    const roles: RoleItem[] = [
      { id: 'role-2', name: 'Agent', project_id: 2 },
      { id: 'role-4', name: 'Cashier', project_id: 4 },
      { id: 'role-any', name: 'Viewer', project_id: null },
    ];
    expect(rolesOfProject(roles, 4).map((o) => o.value)).toEqual([
      'role-4',
      'role-any',
    ]);
  });

  it('offers active users as managers, without the user edited', () => {
    const base = { is_deleted: 0, is_locked: 0, user_name: 'u', email: 'e' };
    const employees = [
      { ...base, id: 'a', full_name: 'Active' },
      { ...base, id: 'b', full_name: 'Locked', is_locked: 1 },
      { ...base, id: 'c', full_name: 'Deleted', is_deleted: 1 },
      { ...base, id: 'd', full_name: 'Self' },
    ] as Employee[];
    expect(toManagerOptions(employees, 'd')).toEqual([
      { value: 'a', label: 'Active' },
    ]);
  });
});
