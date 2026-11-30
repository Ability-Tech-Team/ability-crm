'use client';

import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import AccessDenied from '@/src/components/AccessDenied';
import Form, { ButtonConfig } from '@/src/components/Form';
import { useRoutePrivileges } from '@/src/hooks/useCurrentUserPrivileges';
import { useDropdowns } from '@/src/hooks/useDropdowns';
import { PRIVILEGE_IDS } from '@/src/lib/currentUserPrivileges';
import { getRoles, type RoleItem } from '@/src/services/roles';
import { ALL_PROJECTS_ID } from '@/src/services/projects';
import {
  createEmployee,
  updateEmployee,
  getEmployees,
  type CreateEmployeeDto,
  type UpdateEmployeeDto,
  type Employee,
} from '@/src/services/employees';
import type { SelectOption } from '@/src/components/ui/Select';
import { useRouter } from '@/src/i18n/navigation';
import { useResponseMessage } from '@/src/hooks/useResponseMessage';
import { useIsSuperAdmin } from '@/src/hooks/useIsSuperAdmin';
import { useProjectScopeStore } from '@/src/store/useProjectScopeStore';
import MultiProjectUserForm from './components/MultiProjectUserForm';
import { useProjectLookups } from './hooks/useProjectLookups';
import {
  createUserSchema,
  editUserSchema,
  personFields,
  projectFields,
  type UserFormData,
} from './schema';
import type { ProjectLookups } from './types';
import { rolesOfProject, toManagerOptions, toSelectOptions } from './utils';

const NO_LOOKUPS: ProjectLookups = {
  departments: [],
  positions: [],
  employeeTypes: [],
  safes: [],
  managers: [],
};

export default function AddUser() {
  const t = useTranslations('users');
  const tForm = useTranslations('form');
  const searchParams = useSearchParams();
  const router = useRouter();
  const { success: showSuccess, error: showError } = useResponseMessage();
  const editId = searchParams.get('edit');
  const isEditMode = !!editId;
  const addUserPrivileges = useRoutePrivileges('/users/add');
  const manageUserPrivileges = useRoutePrivileges('/users/manage');
  const canCreateUser = addUserPrivileges.canAccess;
  const canEditUser = manageUserPrivileges.hasPrivilege(PRIVILEGE_IDS.EDIT);
  const isSuperAdmin = useIsSuperAdmin();
  // The Super Admin creates a user in one or more projects, each with that
  // project's own lists (components/MultiProjectUserForm.tsx).
  const isMultiProjectCreate = isSuperAdmin && !isEditMode;

  // ── Edit-mode employee data, and the managers ────────────────
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [isLoadingEmployee, setIsLoadingEmployee] = useState(() => isEditMode);
  const [employees, setEmployees] = useState<Employee[]>([]);

  useEffect(() => {
    if (isMultiProjectCreate) return;
    const controller = new AbortController();

    getEmployees({ name: '', page: 1, limit: 1000 }, controller.signal)
      .then(({ employees: items }) => {
        setEmployees(items);
        if (editId) {
          const found = items.find((e) => e.id === editId);
          if (found) setEmployee(found);
        }
      })
      .catch(() => {
        setEmployees([]);
      })
      .finally(() => setIsLoadingEmployee(false));

    return () => controller.abort();
  }, [editId, isMultiProjectCreate]);

  // ── Dropdowns ────────────────────────────────────────────────
  const { data: dropdowns } = useDropdowns();
  const [roleItems, setRoleItems] = useState<RoleItem[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    // The Super Admin's forms work in any project, so they list every
    // project's roles and show the project's own.
    getRoles(
      {
        limit: 1000,
        ...(isSuperAdmin ? { project_id: ALL_PROJECTS_ID } : {}),
      },
      controller.signal,
    )
      .then(({ roles: items }) => setRoleItems(items))
      .catch(() => {});
    return () => controller.abort();
  }, [isSuperAdmin]);

  // ── The edited user's project (the Super Admin only) ─────────
  // Its lists are that project's, which may not be the header's. Everyone
  // else works in their own project, whose lists the dropdowns hold.
  const scopeProjects = useProjectScopeStore((s) => s.projects);
  const editProjectId =
    isSuperAdmin && isEditMode && employee?.project_id != null
      ? employee.project_id
      : null;
  const { states: editLookupStates } = useProjectLookups(
    editProjectId !== null ? [editProjectId] : [],
  );
  const editLookupState =
    editProjectId !== null ? editLookupStates[editProjectId] : undefined;

  const lookups: ProjectLookups =
    editProjectId !== null
      ? editLookupState?.status === 'ready'
        ? {
            ...editLookupState.lookups,
            managers: editLookupState.lookups.managers.filter(
              (manager) => manager.value !== editId,
            ),
          }
        : NO_LOOKUPS
      : {
          departments: toSelectOptions(dropdowns?.departments),
          positions: toSelectOptions(dropdowns?.positions),
          employeeTypes: toSelectOptions(dropdowns?.employee_types),
          safes: toSelectOptions(dropdowns?.safes),
          managers: toManagerOptions(employees, editId),
        };

  const roles = useMemo<SelectOption[]>(
    () =>
      editProjectId !== null
        ? rolesOfProject(roleItems, editProjectId)
        : roleItems.map((role) => ({ value: role.id, label: role.name })),
    [editProjectId, roleItems],
  );

  const projectSelect: SelectOption[] | undefined =
    isSuperAdmin && isEditMode
      ? [
          ...scopeProjects.map((project) => ({
            value: String(project.id),
            label: project.name,
          })),
          // A project the header doesn't list (e.g. inactive) still shows.
          ...(employee?.project_id != null &&
          !scopeProjects.some((p) => p.id === employee.project_id)
            ? [
                {
                  value: String(employee.project_id),
                  label: employee.project_name ?? String(employee.project_id),
                },
              ]
            : []),
        ]
      : undefined;

  const genderOptions = toSelectOptions(dropdowns?.gender);

  // ── Fields ───────────────────────────────────────────────────
  const fields = [
    ...personFields(tForm, { genderOptions, isEditMode }),
    ...projectFields(tForm, { ...lookups, roles, projectSelect }),
  ];

  // ── Buttons ──────────────────────────────────────────────────
  const buttons: ButtonConfig[] = [
    {
      label: isEditMode ? tForm('save') : tForm('add'),
      loadingLabel: isEditMode ? tForm('updating') : tForm('adding'),
      type: 'submit',
      variant: 'primary',
    },
    {
      label: tForm('clear'),
      type: 'reset',
      variant: 'secondary',
    },
  ];

  // ── Submit ───────────────────────────────────────────────────
  const handleSubmit = async (data: UserFormData) => {
    try {
      if (isEditMode && editId) {
        const payload: UpdateEmployeeDto = {};
        const originalValues = {
          user_name: employee?.user_name ?? '',
          full_name: employee?.full_name ?? '',
          email: employee?.email ?? '',
          phone_number: employee?.phone_number ?? '',
          position_id:
            employee?.position_id != null ? String(employee.position_id) : '',
          department_id:
            employee?.department_id != null
              ? String(employee.department_id)
              : '',
          employee_type_id:
            employee?.employee_type_id != null
              ? String(employee.employee_type_id)
              : '',
          safe_id: employee?.safe_id != null ? String(employee.safe_id) : '',
          manager_id: employee?.manager_id ?? '',
          is_male: String(employee?.is_male ?? ''),
          role_id: employee?.role_id ?? '',
        };

        if (data.full_name !== originalValues.full_name) {
          payload.full_name = data.full_name;
        }
        if (data.phone_number !== originalValues.phone_number) {
          payload.phone_number = data.phone_number;
        }
        if (data.is_male !== originalValues.is_male) {
          payload.is_male = Number(data.is_male);
        }
        if (data.position_id !== originalValues.position_id) {
          payload.position_id = Number(data.position_id);
        }
        if (data.department_id !== originalValues.department_id) {
          payload.department_id = Number(data.department_id);
        }
        if (data.employee_type_id !== originalValues.employee_type_id) {
          payload.employee_type_id = Number(data.employee_type_id);
        }
        if (data.safe_id && data.safe_id !== originalValues.safe_id) {
          payload.safe_id = Number(data.safe_id);
        }
        if ((data.manager_id ?? '') !== originalValues.manager_id) {
          payload.manager_id = data.manager_id ?? '';
        }
        if (data.role_id !== originalValues.role_id) {
          payload.role_id = data.role_id;
        }
        if ((data.email ?? '') !== originalValues.email) {
          payload.email = data.email ?? '';
        }

        if (Object.keys(payload).length > 0) {
          await updateEmployee(editId, payload);
        }
        showSuccess('updateSuccess');
        router.push('/users/manage');
      } else {
        // Anyone but the Super Admin creates users in their own project.
        const payload: CreateEmployeeDto = {
          user_name: data.user_name,
          full_name: data.full_name,
          email: data.email ?? '',
          phone_number: data.phone_number,
          is_male: Number(data.is_male),
          position_id: Number(data.position_id),
          department_id: Number(data.department_id),
          employee_type_id: Number(data.employee_type_id),
          ...(data.safe_id ? { safe_id: Number(data.safe_id) } : {}),
          manager_id: data.manager_id || undefined,
          role_id: data.role_id,
        };

        await createEmployee(payload);
        showSuccess('createSuccess');
        router.push('/users/manage');
      }
    } catch (err) {
      showError(err);
    }
  };

  // ── Initial values (pre-fill from employee when editing) ─────
  const initialValues: UserFormData = useMemo(() => {
    if (isEditMode && employee) {
      return {
        user_name: employee.user_name ?? '',
        full_name: employee.full_name ?? '',
        email: employee.email ?? '',
        phone_number: employee.phone_number ?? '',
        position_id:
          employee.position_id != null ? String(employee.position_id) : '',
        department_id:
          employee.department_id != null ? String(employee.department_id) : '',
        employee_type_id:
          employee.employee_type_id != null
            ? String(employee.employee_type_id)
            : '',
        safe_id: employee.safe_id != null ? String(employee.safe_id) : '',
        manager_id: employee.manager_id ?? '',
        is_male: String(employee.is_male ?? ''),
        role_id: employee.role_id ?? '',
        project_id:
          employee.project_id != null ? String(employee.project_id) : '',
      };
    }
    return {
      user_name: '',
      full_name: '',
      email: '',
      phone_number: '',
      position_id: '',
      department_id: '',
      employee_type_id: '',
      safe_id: '',
      manager_id: '',
      is_male: '',
      role_id: '',
      project_id: '',
    };
  }, [isEditMode, employee]);

  if ((isEditMode && !canEditUser) || (!isEditMode && !canCreateUser)) {
    return (
      <AccessDenied
        fallbackHref={
          manageUserPrivileges.firstAccessibleHref ?? '/users/manage'
        }
      />
    );
  }

  if (isMultiProjectCreate) {
    return (
      <div className="p-6">
        <MultiProjectUserForm
          roleItems={roleItems}
          genderOptions={genderOptions}
        />
      </div>
    );
  }

  if (isEditMode && isLoadingEmployee) {
    return (
      <div className="p-6 text-center text-gray-500">{tForm('loading')}</div>
    );
  }

  return (
    <div className="p-6">
      <Form
        key={isEditMode && employee ? employee.id : 'new'}
        title={`${t('title')} - ${isEditMode ? tForm('save') : tForm('add')}`}
        fields={fields}
        buttons={buttons}
        initialValues={initialValues}
        validationSchema={isEditMode ? editUserSchema : createUserSchema}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
