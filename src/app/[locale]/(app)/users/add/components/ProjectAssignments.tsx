'use client';

import { useTranslations } from 'next-intl';
import Select, { type SelectOption } from '@/src/components/ui/Select';
import type { AccessibleProject } from '@/src/services/projects';
import type {
  AssignmentErrors,
  AssignmentField,
  ProjectAssignment,
  ProjectLookupState,
  ProjectLookups,
} from '../types';

type ProjectAssignmentsProps = {
  /** The projects the Super Admin can choose. */
  projects: AccessibleProject[];
  /** The chosen projects, in the order they are created. */
  assignments: ProjectAssignment[];
  lookups: Record<number, ProjectLookupState>;
  rolesOf: (projectId: number) => SelectOption[];
  /** Shown once the form has been sent. */
  errors: AssignmentErrors | null;
  /** Projects the user was already added to; they can't change any more. */
  added: ReadonlySet<number>;
  /** The project whose `POST /employees` failed last. */
  failedProjectId: number | null;
  disabled: boolean;
  onToggle: (projectId: number, chosen: boolean) => void;
  onChange: (projectId: number, field: AssignmentField, value: string) => void;
  onRetry: (projectId: number) => void;
};

const FIELDS: {
  field: AssignmentField;
  label: string;
  required: boolean;
  options: (lookups: ProjectLookups | null, roles: SelectOption[]) => SelectOption[];
}[] = [
  { field: 'role_id', label: 'role', required: true, options: (_, roles) => roles },
  { field: 'department_id', label: 'department', required: true, options: (l) => l?.departments ?? [] },
  { field: 'position_id', label: 'position', required: true, options: (l) => l?.positions ?? [] },
  { field: 'employee_type_id', label: 'employeeType', required: true, options: (l) => l?.employeeTypes ?? [] },
  { field: 'safe_id', label: 'safe', required: false, options: (l) => l?.safes ?? [] },
  { field: 'manager_id', label: 'manager', required: false, options: (l) => l?.managers ?? [] },
];

/**
 * The Super Admin's choice of a new user's projects. Each chosen project has
 * its own role, department, position, employee type, safe, and manager, from
 * that project's lists, because the user is one employee row per project.
 */
export default function ProjectAssignments({
  projects,
  assignments,
  lookups,
  rolesOf,
  errors,
  added,
  failedProjectId,
  disabled,
  onToggle,
  onChange,
  onRetry,
}: ProjectAssignmentsProps) {
  const t = useTranslations('users');
  const tForm = useTranslations('form');
  const chosen = new Set(assignments.map((a) => a.projectId));
  const nameOf = (projectId: number) =>
    projects.find((p) => p.id === projectId)?.name ?? String(projectId);

  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="text-lg font-semibold">{`${t('projects')} *`}</legend>
      <p className="text-sm text-gray-500">{t('projectsHint')}</p>

      {projects.length === 0 ? (
        <p className="text-sm text-gray-500">{t('noProjectsToChoose')}</p>
      ) : (
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {projects.map((project) => {
            const isAdded = added.has(project.id);
            return (
              <label
                key={project.id}
                className="flex items-center gap-2 cursor-pointer select-none text-sm font-medium text-gray-700"
              >
                <input
                  type="checkbox"
                  checked={chosen.has(project.id)}
                  disabled={disabled || isAdded}
                  onChange={(e) => onToggle(project.id, e.target.checked)}
                  className="h-5 w-5 accent-sky-500 cursor-pointer disabled:cursor-not-allowed"
                />
                {project.name}
              </label>
            );
          })}
        </div>
      )}

      {errors?.noProject && (
        <p className="text-sm text-red-600">{t('projectsRequired')}</p>
      )}

      {assignments.map((assignment) => {
        const { projectId } = assignment;
        const state = lookups[projectId];
        const ready = state?.status === 'ready' ? state.lookups : null;
        const isAdded = added.has(projectId);
        const fieldErrors = errors?.byProject[projectId] ?? {};
        const headingId = `user-project-${projectId}`;

        return (
          <section
            key={projectId}
            aria-labelledby={headingId}
            className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={headingId} className="text-base font-semibold">
                {nameOf(projectId)}
              </h3>
              {isAdded && (
                <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                  {t('projectAdded')}
                </span>
              )}
            </div>

            {failedProjectId === projectId && (
              <p role="alert" className="text-sm text-red-600">
                {t('projectNotAdded', { project: nameOf(projectId) })}
              </p>
            )}

            {state?.status === 'failed' ? (
              <div className="flex flex-wrap items-center gap-3 text-sm text-red-600">
                <span>{t('projectListsFailed')}</span>
                <button
                  type="button"
                  onClick={() => onRetry(projectId)}
                  className="rounded-md border border-gray-300 px-3 py-1 text-gray-700 hover:bg-gray-50"
                >
                  {t('tryAgain')}
                </button>
              </div>
            ) : (
              !ready && (
                <p className="text-sm text-gray-500">{t('projectListsLoading')}</p>
              )
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {FIELDS.map(({ field, label, required, options }) => {
                const error = fieldErrors[field];
                const fieldLabel = tForm(label);
                return (
                  <Select
                    key={field}
                    name={`${field}-${projectId}`}
                    label={required ? `${fieldLabel} *` : fieldLabel}
                    placeholder={fieldLabel}
                    options={options(ready, rolesOf(projectId))}
                    value={assignment[field]}
                    disabled={disabled || isAdded || (field !== 'role_id' && !ready)}
                    onChange={(e) => onChange(projectId, field, e.target.value)}
                    errors={
                      error
                        ? [
                            error === 'roleNotInProject'
                              ? t('roleNotInProject')
                              : t('projectFieldRequired'),
                          ]
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </section>
        );
      })}
    </fieldset>
  );
}
