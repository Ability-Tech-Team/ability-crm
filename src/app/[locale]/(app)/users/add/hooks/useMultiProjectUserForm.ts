import { useCallback, useMemo, useState } from 'react';
import { useResponseMessage } from '@/src/hooks/useResponseMessage';
import { useRouter } from '@/src/i18n/navigation';
import type { RoleItem } from '@/src/services/roles';
import { useProjectScopeStore } from '@/src/store/useProjectScopeStore';
import type { MultiProjectPersonData } from '../schema';
import type { AssignmentField, ProjectAssignment } from '../types';
import {
  buildCreatePayload,
  emptyAssignment,
  rolesOfProject,
  validateAssignments,
} from '../utils';
import { useCreateUserInProjects } from './useCreateUserInProjects';
import { useProjectLookups } from './useProjectLookups';

/**
 * The Super Admin's Add User form: the person, and the projects they join
 * with each project's own fields. The header's project is chosen at first.
 * Sending creates the user in each project in the list's order.
 */
export function useMultiProjectUserForm(roleItems: RoleItem[]) {
  const router = useRouter();
  const { success: showSuccess, error: showError } = useResponseMessage();
  const allProjects = useProjectScopeStore((s) => s.projects);
  const scopeProjectId = useProjectScopeStore((s) => s.projectId);
  // `writeProjectId` takes active projects only.
  const projects = useMemo(
    () => allProjects.filter((project) => project.active),
    [allProjects],
  );

  const initialAssignments = useCallback(
    () =>
      scopeProjectId !== null && projects.some((p) => p.id === scopeProjectId)
        ? [emptyAssignment(scopeProjectId)]
        : [],
    [projects, scopeProjectId],
  );
  const [assignments, setAssignments] =
    useState<ProjectAssignment[]>(initialAssignments);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const { states: lookups, retry } = useProjectLookups(
    assignments.map((a) => a.projectId),
  );
  const { added, failure, create, reset: resetCreated } =
    useCreateUserInProjects();

  const roleProjectById = useMemo(
    () => new Map(roleItems.map((role) => [role.id, role.project_id])),
    [roleItems],
  );
  const rolesOf = useCallback(
    (projectId: number) => rolesOfProject(roleItems, projectId),
    [roleItems],
  );
  const errors = attempted
    ? validateAssignments(assignments, roleProjectById)
    : null;

  const toggleProject = (projectId: number, chosen: boolean) => {
    setAssignments((prev) => {
      if (!chosen) return prev.filter((a) => a.projectId !== projectId);
      if (prev.some((a) => a.projectId === projectId)) return prev;
      // Keep the projects' own order, which is also the order they're created in.
      const order = (id: number) => projects.findIndex((p) => p.id === id);
      return [...prev, emptyAssignment(projectId)].sort(
        (a, b) => order(a.projectId) - order(b.projectId),
      );
    });
  };

  const changeField = (
    projectId: number,
    field: AssignmentField,
    value: string,
  ) => {
    setAssignments((prev) =>
      prev.map((a) => (a.projectId === projectId ? { ...a, [field]: value } : a)),
    );
  };

  const submit = async (person: MultiProjectPersonData) => {
    setAttempted(true);
    if (validateAssignments(assignments, roleProjectById)) return;

    setSubmitting(true);
    const stopped = await create(
      assignments.map((assignment) => buildCreatePayload(person, assignment)),
    ).finally(() => setSubmitting(false));
    if (stopped) {
      showError(stopped.error);
      return;
    }
    showSuccess('createSuccess');
    router.push('/users/manage');
  };

  const reset = () => {
    setAssignments(initialAssignments());
    setAttempted(false);
    resetCreated();
  };

  return {
    projects,
    assignments,
    lookups,
    rolesOf,
    errors,
    added,
    failedProjectId: failure?.projectId ?? null,
    /** The projects can't change while they are being created. */
    submitting,
    /** Show the projects' errors with the person's when the form is sent. */
    markAttempted: () => setAttempted(true),
    toggleProject,
    changeField,
    retry,
    submit,
    reset,
  };
}
