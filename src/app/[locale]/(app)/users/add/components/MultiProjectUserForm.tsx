'use client';

import { useTranslations } from 'next-intl';
import Form, { type ButtonConfig } from '@/src/components/Form';
import type { SelectOption } from '@/src/components/ui/Select';
import type { RoleItem } from '@/src/services/roles';
import { useMultiProjectUserForm } from '../hooks/useMultiProjectUserForm';
import {
  multiProjectPersonSchema,
  personFields,
  type MultiProjectPersonData,
} from '../schema';
import ProjectAssignments from './ProjectAssignments';

const EMPTY_PERSON: MultiProjectPersonData = {
  user_name: '',
  full_name: '',
  email: '',
  phone_number: '',
  is_male: '',
};

/** The Super Admin's Add User: the person once, then each project they join. */
export default function MultiProjectUserForm({
  roleItems,
  genderOptions,
}: {
  roleItems: RoleItem[];
  genderOptions: SelectOption[];
}) {
  const t = useTranslations('users');
  const tForm = useTranslations('form');
  const form = useMultiProjectUserForm(roleItems);
  // Once the person exists in a project, their details are what was sent.
  const personLocked = form.added.size > 0;

  const buttons: ButtonConfig[] = [
    {
      label: tForm('add'),
      loadingLabel: tForm('adding'),
      type: 'submit',
      variant: 'primary',
    },
    { label: tForm('clear'), type: 'reset', variant: 'secondary' },
  ];

  return (
    // The capture runs before the form's own validation, so the projects'
    // errors show together with the person's.
    <div onSubmitCapture={form.markAttempted}>
      <Form
        title={`${t('title')} - ${tForm('add')}`}
        fields={personFields(tForm, {
          genderOptions,
          isEditMode: false,
          locked: personLocked,
        })}
        buttons={buttons}
        initialValues={EMPTY_PERSON}
        validationSchema={multiProjectPersonSchema}
        onSubmit={form.submit}
        onReset={form.reset}
      >
        <ProjectAssignments
          projects={form.projects}
          assignments={form.assignments}
          lookups={form.lookups}
          rolesOf={form.rolesOf}
          errors={form.errors}
          added={form.added}
          failedProjectId={form.failedProjectId}
          disabled={form.submitting}
          onToggle={form.toggleProject}
          onChange={form.changeField}
          onRetry={form.retry}
        />
      </Form>
    </div>
  );
}
