import { useCallback, useRef, useState } from 'react';
import {
  createEmployee,
  type CreateEmployeeDto,
} from '@/src/services/employees';

const NONE_ADDED: ReadonlySet<number> = new Set();

export type CreateFailure = { projectId: number; error: unknown };

/**
 * Creates a user in several projects: one `POST /employees` per project, one
 * after another. The first creates the person (a new email gets a temporary
 * password by mail) or adds an existing one; each later call adds the same
 * person, by email, to its project. It stops at the first failure. Projects
 * already added are remembered and skipped when the form is sent again.
 */
export function useCreateUserInProjects() {
  const addedRef = useRef<ReadonlySet<number>>(NONE_ADDED);
  const [added, setAdded] = useState<ReadonlySet<number>>(NONE_ADDED);
  const [failure, setFailure] = useState<CreateFailure | null>(null);

  /** Null when every project is added, else the failure that stopped it. */
  const create = useCallback(
    async (
      payloads: (CreateEmployeeDto & { project_id: number })[],
    ): Promise<CreateFailure | null> => {
      setFailure(null);
      for (const payload of payloads) {
        if (addedRef.current.has(payload.project_id)) continue;
        try {
          await createEmployee(payload);
          addedRef.current = new Set([...addedRef.current, payload.project_id]);
          setAdded(addedRef.current);
        } catch (error) {
          const stopped = { projectId: payload.project_id, error };
          setFailure(stopped);
          return stopped;
        }
      }
      return null;
    },
    [],
  );

  const reset = useCallback(() => {
    addedRef.current = NONE_ADDED;
    setAdded(NONE_ADDED);
    setFailure(null);
  }, []);

  return { added, failure, create, reset };
}
