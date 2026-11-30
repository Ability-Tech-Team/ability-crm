'use client';

import { useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import AccessDenied from '@/src/components/AccessDenied';
import MainBox from '@/src/components/ui/MainBox';
import AddEntryModal from '@/src/components/ui/AddEntryModal';
import ConfirmModal from '@/src/components/ui/ConfirmModal';
import Select from '@/src/components/ui/Select';
import { useRoutePrivileges } from '@/src/hooks/useCurrentUserPrivileges';
import { useSubProjectOptions } from '@/src/hooks/useSubProjectOptions';
import { PRIVILEGE_IDS } from '@/src/lib/currentUserPrivileges';
import DefinitionPageHeader from '../_shared/components/DefinitionPageHeader';
import DefinitionSearchBar from '../_shared/components/DefinitionSearchBar';
import LocationsTable from './components/LocationsTable';
import { useLocationPage } from './hooks/useLocationPage';
import { getLocationModalFields } from './schema';
import { getLocationInitialValues } from './utils';

export default function LocationPage() {
  const tForm = useTranslations('form');
  const tCommon = useTranslations('common');
  const tLoc = useTranslations('locations');
  const privileges = useRoutePrivileges('/definitions/location');
  const canAdd = privileges.hasPrivilege(PRIVILEGE_IDS.ADD);
  const canEdit = privileges.hasPrivilege(PRIVILEGE_IDS.EDIT);
  const canDelete = privileges.hasPrivilege(PRIVILEGE_IDS.DELETE);
  // A location sits under a sub-project, as a sub-project sits under its
  // project: the list shows all of the project's, or one sub-project's tree.
  const subProjects = useSubProjectOptions();
  const [subProjectFilter, setSubProjectFilter] = useState('');
  const filteredSubProjectId = subProjects?.some(
    (subProject) => String(subProject.id) === subProjectFilter,
  )
    ? Number(subProjectFilter)
    : undefined;
  const subProjectOptions = useMemo(
    () =>
      (subProjects ?? []).map((subProject) => ({
        value: String(subProject.id),
        label:
          subProject.name && subProject.name !== subProject.project_code
            ? `${subProject.project_code} – ${subProject.name}`
            : subProject.project_code,
      })),
    [subProjects],
  );
  const subProjectNames = useMemo(
    () => new Map(subProjectOptions.map((option) => [option.value, option.label])),
    [subProjectOptions],
  );
  const {
    locationTypeOptions,
    isLoading,
    expanded,
    toggleExpand,
    modalOpen,
    editTarget,
    parentForNew,
    saving,
    deleteTarget,
    isDeleting,
    statusTarget,
    nextStatusValue,
    openStatusAction,
    clearStatusAction,
    confirmStatusChange,
    isUpdatingStatus,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    isSearching,
    handleSearch,
    handleClearSearch,
    flattenedData,
    openAddRootModal,
    openAddChildModal,
    openEditModal,
    closeModal,
    requestDelete,
    clearDeleteTarget,
    handleSave,
    confirmDelete,
  } = useLocationPage(filteredSubProjectId);

  // Only a root names its sub-project; a sub-location is in its parent's.
  const isRootForm = editTarget
    ? editTarget.parent_location_id == null
    : parentForNew == null;
  const modalFields = useMemo(
    () =>
      getLocationModalFields(
        tForm,
        tLoc,
        locationTypeOptions,
        isRootForm
          ? {
              options: subProjectOptions,
              hint: editTarget ? tLoc('subProjectMoveHint') : undefined,
            }
          : null,
      ),
    [editTarget, isRootForm, locationTypeOptions, subProjectOptions, tForm, tLoc],
  );
  const subProjectLabel = useCallback(
    (subProjectId: number | null | undefined) =>
      (subProjectId ? subProjectNames.get(String(subProjectId)) : undefined) ??
      tLoc('defaultSubProject'),
    [subProjectNames, tLoc],
  );

  const modalTitle = useMemo(() => {
    if (editTarget) {
      return tForm('edit');
    }

    if (parentForNew != null) {
      return tLoc('addChild');
    }

    return tLoc('addRoot');
  }, [editTarget, parentForNew, tForm, tLoc]);

  if (!privileges.canAccess) {
    return <AccessDenied fallbackHref={privileges.firstAccessibleHref} />;
  }

  return (
    <div className="p-6">
      <MainBox>
        <DefinitionPageHeader
          title={tLoc('title')}
          addLabel={tLoc('addRoot')}
          canAdd={canAdd}
          onAdd={openAddRootModal}
        />

        <div className="mb-4 max-w-sm">
          <Select
            label={tLoc('subProject')}
            name="sub_project_filter"
            options={subProjectOptions}
            placeholder={tLoc('allSubProjects')}
            value={filteredSubProjectId ? String(filteredSubProjectId) : ''}
            onChange={(event) => {
              setSubProjectFilter(event.target.value);
              // A search ran in the previous sub-project's tree.
              handleClearSearch();
            }}
          />
        </div>

        <DefinitionSearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          onSearch={handleSearch}
          onClear={handleClearSearch}
          placeholder={tForm('searchByName')}
          searchLabel={tForm('search')}
          searchingLabel={tForm('searching')}
          isSearching={isSearching}
          statusValue={statusFilter}
          onStatusChange={setStatusFilter}
          allLabel={tCommon('all')}
          activeLabel={tForm('isActive')}
          inactiveLabel={tForm('inactive')}
        />

        <LocationsTable
          rows={flattenedData}
          tForm={tForm}
          tLoc={tLoc}
          expanded={expanded}
          canAdd={canAdd}
          canEdit={canEdit}
          canDelete={canDelete}
          isLoading={isLoading}
          isSearching={isSearching}
          onToggleExpand={toggleExpand}
          onAddChild={openAddChildModal}
          onEdit={openEditModal}
          onDelete={requestDelete}
          onToggleStatus={openStatusAction}
          subProjectLabel={subProjectLabel}
        />
      </MainBox>

      <AddEntryModal
        open={modalOpen}
        title={modalTitle}
        fields={modalFields}
        saveLabel={
          saving
            ? editTarget
              ? tForm('updating')
              : tForm('adding')
            : tForm('save')
        }
        cancelLabel={tForm('cancel')}
        isSaving={saving}
        onSave={handleSave}
        onCancel={closeModal}
        initialValues={getLocationInitialValues(
          editTarget,
          filteredSubProjectId ? String(filteredSubProjectId) : '',
        )}
      />

      <ConfirmModal
        open={!!statusTarget && nextStatusValue !== null}
        title={nextStatusValue === 1 ? tForm('activate') : tForm('deactivate')}
        message={
          statusTarget
            ? nextStatusValue === 1
              ? tForm('activateConfirm', { name: statusTarget.name })
              : tForm('deactivateConfirm', { name: statusTarget.name })
            : ''
        }
        confirmLabel={
          nextStatusValue === 1 ? tForm('activate') : tForm('deactivate')
        }
        cancelLabel={tForm('cancel')}
        confirmVariant={nextStatusValue === 1 ? 'success' : 'danger'}
        isLoading={isUpdatingStatus}
        onConfirm={confirmStatusChange}
        onCancel={clearStatusAction}
      />

      <ConfirmModal
        open={!!deleteTarget}
        title={tForm('delete')}
        message={`${tForm('delete')} "${deleteTarget?.name ?? ''}"?`}
        confirmLabel={tForm('delete')}
        cancelLabel={tForm('cancel')}
        confirmVariant="danger"
        isLoading={isDeleting}
        onConfirm={confirmDelete}
        onCancel={clearDeleteTarget}
      />
    </div>
  );
}
