import { z } from 'zod';
import type { FieldConfig } from '@/src/components/Form';
import type { SelectOption } from '@/src/components/ui/Select';
import {
  debitAmountProblem,
  NON_NEGATIVE_WHOLE_NUMBER,
  WHOLE_NUMBER,
} from '@/src/lib/unitFields';

/** The translate function the unit forms take, bound to `units`. */
export type Translate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/**
 * Editing a unit (`POST /projects/units/update/:id`): the details the units
 * sheet and the Imports entry form set. The unit number and sub-project are
 * fixed (`UpdateUnitDto` doesn't take them); the location has its own
 * Assign Location action, and the status its Activate/Deactivate.
 */
export function createUnitEditSchema(t: Translate) {
  const required = t('edit.required');
  const blankOr = (pattern: RegExp, message: string) =>
    z
      .string()
      .optional()
      .refine((value) => !value?.trim() || pattern.test(value.trim()), message);

  return z.object({
    unit_type_id: z.string().min(1, required),
    total_area: z
      .string()
      .trim()
      .min(1, required)
      .refine(
        (value) => Number.isFinite(Number(value)) && Number(value) >= 0,
        t('edit.nonNegativeNumber'),
      ),
    floor: blankOr(WHOLE_NUMBER, t('edit.wholeNumber')),
    address: z.string().max(255, t('edit.tooLong')).optional(),
    room_no: blankOr(NON_NEGATIVE_WHOLE_NUMBER, t('edit.wholeNumber')),
    path_room_no: blankOr(NON_NEGATIVE_WHOLE_NUMBER, t('edit.wholeNumber')),
    living_room_no: blankOr(NON_NEGATIVE_WHOLE_NUMBER, t('edit.wholeNumber')),
    balcony_no: blankOr(NON_NEGATIVE_WHOLE_NUMBER, t('edit.wholeNumber')),
    delivery_date: z.string().optional(),
    contracting_date: z.string().optional(),
    notes: z.string().max(1000, t('edit.tooLong')).optional(),
    is_furnished: z.string().optional(),
    is_broker: z.string().optional(),
  });
}

export type UnitEditValues = z.infer<ReturnType<typeof createUnitEditSchema>>;

export function getUnitEditFields(
  t: Translate,
  options: { unitTypes: SelectOption[] },
): FieldConfig[] {
  const number = (name: string, label: string): FieldConfig => ({
    name,
    label: t(label),
    inputMode: 'numeric',
    maxLength: 9,
  });

  return [
    {
      name: 'unit_type_id',
      label: t('detail.unitType'),
      fieldType: 'select',
      options: options.unitTypes,
    },
    {
      name: 'total_area',
      label: t('detail.totalArea'),
      inputMode: 'decimal',
      positiveNumberOnly: true,
      maxLength: 12,
    },
    number('floor', 'detail.floor'),
    { name: 'address', label: t('detail.address'), maxLength: 255 },
    number('room_no', 'detail.rooms'),
    number('path_room_no', 'detail.bathrooms'),
    number('living_room_no', 'detail.livingRooms'),
    number('balcony_no', 'detail.balconies'),
    { name: 'delivery_date', label: t('detail.deliveryDate'), type: 'date' },
    {
      name: 'contracting_date',
      label: t('detail.contractingDate'),
      type: 'date',
    },
    {
      name: 'notes',
      label: t('detail.notes'),
      fieldType: 'textarea',
      rows: 2,
      maxLength: 1000,
      containerClassName: 'sm:col-span-2',
    },
    {
      name: 'is_furnished',
      label: t('detail.isFurnished'),
      fieldType: 'checkbox',
    },
    { name: 'is_broker', label: t('detail.isBroker'), fieldType: 'checkbox' },
  ];
}

/** Setting the unit's debt (`POST /projects/units/debt/:unit_id`), as a unit debts sheet row does. */
export function createUnitDebtSchema(t: Translate) {
  return z.object({
    debit_amount: z
      .string()
      .trim()
      .min(1, t('edit.required'))
      .superRefine((value, ctx) => {
        const problem = debitAmountProblem(value);
        if (problem) ctx.addIssue({ code: 'custom', message: t(`edit.${problem}`) });
      }),
  });
}

export type UnitDebtValues = z.infer<ReturnType<typeof createUnitDebtSchema>>;

export function getUnitDebtFields(t: Translate): FieldConfig[] {
  return [
    {
      name: 'debit_amount',
      label: t('detail.debitAmount'),
      inputMode: 'decimal',
      autoComplete: 'off',
      maxLength: 24,
      containerClassName: 'sm:col-span-2',
    },
  ];
}
