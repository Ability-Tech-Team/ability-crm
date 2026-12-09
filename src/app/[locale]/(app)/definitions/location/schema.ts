import type { ModalField } from '@/src/components/ui/AddEntryModal';
import type { SelectOption } from '@/src/components/ui/Select';
import type { LocationTypeSelectOption } from './types';

/** The Sub-project select a root location's form gets; a sub-location has none. */
export type LocationSubProjectField = {
  options: SelectOption[];
  /** Shown when the root is edited: moving it moves its sub-locations too. */
  hint?: string;
};

export function getLocationModalFields(
  tForm: (key: string) => string,
  tLoc: (key: string) => string,
  locationTypeOptions: LocationTypeSelectOption[],
  subProject: LocationSubProjectField | null = null,
): ModalField[] {
  return [
    { name: 'en_name', label: tForm('enName'), required: true, language: 'en' },
    { name: 'ar_name', label: tForm('arName'), required: true, language: 'ar' },
    {
      name: 'location_type_id',
      label: tLoc('locationType'),
      type: 'select',
      options: locationTypeOptions,
      required: true,
    },
    {
      name: 'location_code',
      label: tLoc('locationCode'),
    },
    ...(subProject
      ? [
          {
            name: 'sub_project_id',
            label: tLoc('subProject'),
            type: 'select' as const,
            options: subProject.options,
            // Left empty, the API puts a new root in the default sub-project.
            placeholder: tLoc('defaultSubProject'),
            hint: subProject.hint,
          },
        ]
      : []),
  ];
}
