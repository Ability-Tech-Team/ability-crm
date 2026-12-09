import type { ModalField } from '@/src/components/ui/AddEntryModal';

export function getUnitBlockCategoriesModalFields(
  tForm: (key: string) => string,
): ModalField[] {
  return [
    {
      name: 'en_name',
      language: 'en',
      label: tForm('enName'),
      required: true,
    },
    {
      name: 'ar_name',
      language: 'ar',
      label: tForm('arName'),
      required: true,
    },
  ];
}
