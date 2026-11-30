import { z } from 'zod';
import type { FieldConfig } from '@/src/components/Form';
import type { ModalField } from '@/src/components/ui/AddEntryModal';
import { RELATION_MAX_LENGTH } from '@/src/services/customerRelatives';

/** The translate function bound to `customers.relatives`. */
export type Translate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export const relativesSearchSchema = z.object({
  project_id: z.string().optional(),
  search: z.string().optional(),
});

export type RelativesSearchForm = z.infer<typeof relativesSearchSchema>;

export function getRelativesSearchFields(t: Translate): FieldConfig[] {
  return [
    {
      name: 'search',
      label: t('search'),
      placeholder: t('searchPlaceholder'),
      maxLength: 255,
    },
  ];
}

/** Editing a relative changes only the relation; their details are the customer's. */
export function getRelationFields(t: Translate): ModalField[] {
  return [
    {
      name: 'relation',
      label: t('columns.relation'),
      required: true,
      maxLength: RELATION_MAX_LENGTH,
      hint: t('relationHint'),
    },
  ];
}
