'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useResponseMessage } from '@/src/hooks/useResponseMessage';
import {
  getRelatives,
  setRelativeStatus,
  updateRelative,
} from '@/src/services/customerRelatives';
import type { RelativesSearchForm } from '../schema';
import type {
  RelativeRow,
  RelativeStatusChange,
  RelativesSearch,
} from '../types';
import { buildRelativesSearch, nextStatus, relationValue } from '../utils';

const LIMIT = 10;

/**
 * The relatives on the project's units (`GET /customers/relatives`), with the
 * relation's edit and the Activate/Deactivate switch. Relatives are added on
 * Imports → Relatives; the CRM deactivates them, never deletes them.
 */
export function useRelativesPage() {
  const { success: showSuccess, error: showError } = useResponseMessage();
  const [rows, setRows] = useState<RelativeRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(LIMIT);
  const [search, setSearch] = useState<RelativesSearch | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editTarget, setEditTarget] = useState<RelativeRow | null>(null);
  const [statusChange, setStatusChange] = useState<RelativeStatusChange | null>(
    null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const load = useCallback(
    async (next: RelativesSearch, page: number, limit: number) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsLoading(true);
      setLoadFailed(false);
      try {
        const result = await getRelatives(
          { ...next, page, limit },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setRows(result.relatives);
        setTotalCount(result.totalCount);
      } catch (err: unknown) {
        if ((err as { name?: string }).name === 'CanceledError') return;
        setRows([]);
        setTotalCount(0);
        setLoadFailed(true);
        showError(err);
      } finally {
        if (abortRef.current === controller) setIsLoading(false);
      }
    },
    [showError],
  );

  const handleSearch = useCallback(
    async (form: RelativesSearchForm) => {
      const next = buildRelativesSearch(form);
      setSearch(next);
      setCurrentPage(1);
      await load(next, 1, pageSize);
    },
    [load, pageSize],
  );

  const handleReset = useCallback(() => {
    abortRef.current?.abort();
    setSearch(null);
    setRows([]);
    setTotalCount(0);
    setCurrentPage(1);
    setLoadFailed(false);
  }, []);

  const handlePageChange = useCallback(
    async (page: number) => {
      if (!search || page === currentPage) return;
      setCurrentPage(page);
      await load(search, page, pageSize);
    },
    [currentPage, load, pageSize, search],
  );

  const handlePageSizeChange = useCallback(
    async (size: number) => {
      setPageSize(size);
      setCurrentPage(1);
      if (search) await load(search, 1, size);
    },
    [load, search],
  );

  const reload = useCallback(async () => {
    if (search) await load(search, currentPage, pageSize);
  }, [currentPage, load, pageSize, search]);

  // Writes go to the project the list shows (the Super Admin's filter).
  const projectId = search?.project_id;

  const saveRelation = useCallback(
    async (values: Record<string, string>) => {
      const relation = relationValue(values.relation);
      if (!editTarget || !relation || isSaving) return;
      setIsSaving(true);
      try {
        await updateRelative(editTarget.id, {
          relation,
          project_id: projectId,
        });
        showSuccess('updateSuccess');
        setEditTarget(null);
        await reload();
      } catch (err) {
        showError(err);
      } finally {
        setIsSaving(false);
      }
    },
    [editTarget, isSaving, projectId, reload, showError, showSuccess],
  );

  const askStatusChange = useCallback((row: RelativeRow) => {
    setStatusChange({ row, next: nextStatus(row) });
  }, []);

  const confirmStatusChange = useCallback(async () => {
    if (!statusChange || isSaving) return;
    setIsSaving(true);
    try {
      await setRelativeStatus(
        statusChange.row.id,
        statusChange.next,
        projectId,
      );
      showSuccess('statusChangeSuccess');
      setStatusChange(null);
      await reload();
    } catch (err) {
      showError(err);
      setStatusChange(null);
    } finally {
      setIsSaving(false);
    }
  }, [isSaving, projectId, reload, showError, showSuccess, statusChange]);

  return {
    rows,
    totalCount,
    currentPage,
    pageSize,
    pageLimit: LIMIT,
    hasSearched: search !== null,
    isLoading,
    loadFailed,
    isSaving,
    editTarget,
    setEditTarget,
    statusChange,
    setStatusChange,
    handleSearch,
    handleReset,
    handlePageChange,
    handlePageSizeChange,
    saveRelation,
    askStatusChange,
    confirmStatusChange,
  };
}
