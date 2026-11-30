'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Pencil } from 'lucide-react';
import AccessDenied from '@/src/components/AccessDenied';
import Form, { type ButtonConfig } from '@/src/components/Form';
import AddEntryModal from '@/src/components/ui/AddEntryModal';
import ConfirmModal from '@/src/components/ui/ConfirmModal';
import DataTable, { type ColumnDef } from '@/src/components/ui/DataTable';
import MainBox from '@/src/components/ui/MainBox';
import ToggleSwitch from '@/src/components/ui/ToggleSwitch';
import { useRoutePrivileges } from '@/src/hooks/useCurrentUserPrivileges';
import { useProjectFilter } from '@/src/hooks/useProjectFilter';
import { Link } from '@/src/i18n/navigation';
import { CUSTOMER_RELATIVES_ACCESS_HREFS } from '@/src/lib/currentUserPrivileges';
import { useRelativesPage } from './hooks/useRelativesPage';
import {
  getRelationFields,
  getRelativesSearchFields,
  relativesSearchSchema,
} from './schema';
import type { RelativeRow } from './types';

const linkClass = 'font-medium text-sky-700 hover:underline';

/**
 * Customers → Relatives: the relatives on the project's units, added on
 * Imports → Relatives. The relation can be edited and a relative deactivated
 * or reactivated; they are never deleted. Their own details are the
 * customer's (Edit on their page).
 */
export default function CustomerRelativesPage() {
  const t = useTranslations('customers.relatives');
  const tCustomers = useTranslations('customers');
  const tForm = useTranslations('form');
  const privileges = useRoutePrivileges(CUSTOMER_RELATIVES_ACCESS_HREFS);
  const projectFilter = useProjectFilter();
  const page = useRelativesPage();

  const fields = useMemo(
    () => [...projectFilter.fields, ...getRelativesSearchFields(t)],
    [projectFilter.fields, t],
  );
  const relationFields = useMemo(() => getRelationFields(t), [t]);

  const buttons: ButtonConfig[] = [
    {
      label: tForm('search'),
      loadingLabel: tForm('searching'),
      type: 'submit',
      variant: 'primary',
    },
    { label: tForm('clear'), type: 'reset', variant: 'secondary' },
  ];

  const columns: ColumnDef<RelativeRow>[] = [
    {
      id: 'relative',
      label: t('columns.relative'),
      alwaysVisible: true,
      cell: (row) => (
        <Link href={`/customers/${row.relative.id}`} className={linkClass}>
          {row.relative.customer_name}
        </Link>
      ),
    },
    {
      id: 'id_number',
      label: tCustomers('columns.idNumber'),
      cell: (row) => row.relative.id_number ?? '—',
    },
    {
      id: 'mobile_number',
      label: tCustomers('columns.mobileNumber'),
      cell: (row) => (
        <span dir="ltr">{row.relative.mobile_number ?? '—'}</span>
      ),
    },
    {
      id: 'owner',
      label: t('columns.owner'),
      cell: (row) =>
        row.owner ? (
          <Link href={`/customers/${row.owner.id}`} className={linkClass}>
            {row.owner.customer_name}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      id: 'relation',
      label: t('columns.relation'),
      alwaysVisible: true,
      cell: (row) => row.relation ?? '—',
    },
    {
      id: 'unit',
      label: tCustomers('columns.unitNumber'),
      alwaysVisible: true,
      cell: (row) => (
        <Link href={`/units/${row.unit.id}`} className={linkClass}>
          {row.unit.unit_number}
        </Link>
      ),
    },
    {
      id: 'sub_project',
      label: t('columns.subProject'),
      cell: (row) => row.unit.sub_project_code ?? '—',
    },
    {
      id: 'start_date',
      label: t('columns.startDate'),
      cell: (row) => row.start_date ?? '—',
    },
    {
      id: 'end_date',
      label: t('columns.endDate'),
      cell: (row) => row.end_date ?? '—',
    },
    {
      id: 'is_active',
      label: tForm('status'),
      alwaysVisible: true,
      cell: (row) => (
        <ToggleSwitch
          checked={row.is_active === 1}
          onChange={() => page.askStatusChange(row)}
          disabled={page.isSaving}
        />
      ),
    },
    {
      id: 'actions',
      label: tForm('actions'),
      alwaysVisible: true,
      cell: (row) => (
        <button
          type="button"
          onClick={() => page.setEditTarget(row)}
          className="rounded-lg p-2 text-sky-700 transition-colors hover:bg-sky-50"
          title={t('editRelation')}
          aria-label={t('editRelation')}
        >
          <Pencil size={16} />
        </button>
      ),
    },
  ];

  if (!privileges.canAccess) {
    return <AccessDenied fallbackHref={privileges.firstAccessibleHref} />;
  }

  const statusRow = page.statusChange?.row;
  const deactivating = page.statusChange?.next === 0;

  return (
    <div className="flex flex-col gap-6 p-6">
      <Form
        title={`${tCustomers('title')} - ${t('title')}`}
        headerContent={
          <p className="text-sm text-slate-600">{t('description')}</p>
        }
        fields={fields}
        buttons={buttons}
        initialValues={{ project_id: projectFilter.initialValue, search: '' }}
        validationSchema={relativesSearchSchema}
        onSubmit={page.handleSearch}
        onReset={page.handleReset}
        autoSubmit
      />

      {page.loadFailed && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {t('loadError')}
        </div>
      )}

      {page.hasSearched && (
        <MainBox>
          <DataTable<RelativeRow>
            title={`${t('results')} (${page.totalCount})`}
            columns={columns}
            data={page.rows}
            rowKey={(row) => row.id}
            loading={page.isLoading}
            emptyState={t('noRelativesFound')}
            itemsPerPage={page.pageLimit}
            pageSize={page.pageSize}
            currentPage={page.currentPage}
            totalCount={page.totalCount}
            onPageChange={(next) => void page.handlePageChange(next)}
            onPageSizeChange={(size) => void page.handlePageSizeChange(size)}
            rowClassName={(row) => (row.is_active === 1 ? undefined : 'opacity-60')}
            persistKey="customer-relatives-columns"
            showColumnToggle
          />
        </MainBox>
      )}

      <AddEntryModal
        open={page.editTarget !== null}
        title={t('editRelationTitle', {
          name: page.editTarget?.relative.customer_name ?? '',
        })}
        fields={relationFields}
        initialValues={{ relation: page.editTarget?.relation ?? '' }}
        saveLabel={tForm('save')}
        cancelLabel={tForm('cancel')}
        isSaving={page.isSaving}
        onSave={page.saveRelation}
        onCancel={() => page.setEditTarget(null)}
      />

      <ConfirmModal
        open={statusRow !== undefined}
        title={deactivating ? t('deactivateTitle') : t('activateTitle')}
        message={
          deactivating
            ? t('deactivateMessage', {
                name: statusRow?.relative.customer_name ?? '',
                unit: statusRow?.unit.unit_number ?? '',
              })
            : t('activateMessage', {
                name: statusRow?.relative.customer_name ?? '',
                unit: statusRow?.unit.unit_number ?? '',
              })
        }
        confirmLabel={deactivating ? tForm('deactivate') : tForm('activate')}
        cancelLabel={tForm('cancel')}
        confirmVariant={deactivating ? 'danger' : 'success'}
        isLoading={page.isSaving}
        onCancel={() => page.setStatusChange(null)}
        onConfirm={() => void page.confirmStatusChange()}
      />
    </div>
  );
}
