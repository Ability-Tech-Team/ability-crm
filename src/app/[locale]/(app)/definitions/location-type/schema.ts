import type { ModalField } from '@/src/components/ui/AddEntryModal';

export function getLocationTypeModalFields(
  tForm: (key: string) => string,
): ModalField[] {
  return [
    { name: 'en_name', label: tForm('enName'), required: true, language: 'en' },
    { name: 'ar_name', label: tForm('arName'), required: true, language: 'ar' },
  ];
}
