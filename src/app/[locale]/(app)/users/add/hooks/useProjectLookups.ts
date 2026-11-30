import { useCallback, useEffect, useRef, useState } from 'react';
import { runAfterCommit } from '@/src/lib/runAfterCommit';
import { getAllDropdowns } from '@/src/services/dropdowns';
import { getEmployees } from '@/src/services/employees';
import type { ProjectLookupState } from '../types';
import { toProjectLookups } from '../utils';

/**
 * Each project's lists for the user form (the Super Admin only, who names the
 * project): its departments, positions, employee types, and safes from
 * `GET /definitions/all-dropdowns?project_id=`, and its users as managers from
 * `GET /employees?project_id=`. A project is loaded once; a failed one can be
 * tried again. A project not loaded yet has no entry (show it as loading).
 */
export function useProjectLookups(projectIds: readonly number[]) {
  const [states, setStates] = useState<Record<number, ProjectLookupState>>({});
  const [attempt, setAttempt] = useState(0);
  // Projects whose load finished (ready or failed), and those started.
  const settled = useRef(new Set<number>());
  const started = useRef(new Set<number>());
  const key = projectIds.join(',');

  const load = useCallback(async (projectId: number, signal: AbortSignal) => {
    setStates((prev) => ({ ...prev, [projectId]: { status: 'loading' } }));
    try {
      const [dropdowns, { employees }] = await Promise.all([
        getAllDropdowns(signal, projectId),
        getEmployees({ project_id: projectId, page: 1, limit: 1000 }, signal),
      ]);
      settled.current.add(projectId);
      setStates((prev) => ({
        ...prev,
        [projectId]: {
          status: 'ready',
          lookups: toProjectLookups(dropdowns.result ?? {}, employees),
        },
      }));
    } catch {
      // Aborted: the next run (or nothing, after unmount) loads it again.
      if (signal.aborted) return;
      settled.current.add(projectId);
      setStates((prev) => ({ ...prev, [projectId]: { status: 'failed' } }));
    }
  }, []);

  useEffect(() => {
    // The same sets for the hook's life; only their contents change.
    const startedIds = started.current;
    const settledIds = settled.current;
    const pending = (key ? key.split(',').map(Number) : []).filter(
      (id) => !startedIds.has(id),
    );
    if (pending.length === 0) return;

    const controller = new AbortController();
    pending.forEach((id) => startedIds.add(id));
    const cancel = runAfterCommit(() => {
      pending.forEach((id) => void load(id, controller.signal));
    });
    return () => {
      cancel();
      controller.abort();
      // What this run didn't finish is started again by the next one.
      pending.forEach((id) => {
        if (!settledIds.has(id)) startedIds.delete(id);
      });
    };
  }, [key, attempt, load]);

  const retry = useCallback((projectId: number) => {
    settled.current.delete(projectId);
    started.current.delete(projectId);
    setAttempt((n) => n + 1);
  }, []);

  return { states, retry };
}
