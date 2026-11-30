import { describe, expect, it } from 'vitest';
import type { Unit } from '@/src/services/units';
import { createUnitDebtSchema, createUnitEditSchema } from './schema';
import { buildUnitUpdatePayload, getUnitEditInitialValues } from './utils';

const unit = {
  id: 7,
  unit_id: 7,
  unit_number: 'A-101',
  project_id: 3,
  notes: 'Corner unit',
  is_active: 1,
  is_broker: 0,
  delivery_date: '2026-01-15T00:00:00.000Z',
  contracting_date: null,
  unit_specifications: {
    id: 70,
    unit_type_id: 2,
    location_id: 9,
    address: 'Block A',
    total_area: '120.5',
    floor: 3,
    room_no: 2,
    path_room_no: 1,
    living_room_no: 1,
    balcony_no: null,
    is_furnished: 1,
    unit_type_name: 'Apartment',
  },
} as unknown as Unit;

const t = (key: string) => key;

describe('unit edit form', () => {
  it('starts from the unit as loaded', () => {
    expect(getUnitEditInitialValues(unit)).toEqual({
      unit_type_id: '2',
      total_area: '120.5',
      floor: '3',
      address: 'Block A',
      room_no: '2',
      path_room_no: '1',
      living_room_no: '1',
      balcony_no: '',
      delivery_date: '2026-01-15',
      contracting_date: '',
      notes: 'Corner unit',
      is_furnished: '1',
      is_broker: '0',
    });
  });

  it('sends nothing when nothing changed', () => {
    expect(buildUnitUpdatePayload(unit, getUnitEditInitialValues(unit))).toBeNull();
  });

  it('sends only what changed, in the unit\'s project, a cleared field as null', () => {
    const values = {
      ...getUnitEditInitialValues(unit),
      floor: '',
      total_area: '130',
      notes: '  ',
      contracting_date: '2026-02-01',
      is_broker: '1',
    };
    expect(buildUnitUpdatePayload(unit, values)).toEqual({
      unit_id: 7,
      project_id: 3,
      notes: null,
      contracting_date: '2026-02-01',
      is_broker: 1,
      unit_specifications: { total_area: 130, floor: null },
    });
  });

  it('checks the counts and the area', () => {
    const schema = createUnitEditSchema(t);
    const base = getUnitEditInitialValues(unit);
    expect(schema.safeParse(base).success).toBe(true);
    expect(schema.safeParse({ ...base, room_no: '-1' }).success).toBe(false);
    expect(schema.safeParse({ ...base, floor: '-1' }).success).toBe(true);
    expect(schema.safeParse({ ...base, total_area: '' }).success).toBe(false);
    expect(schema.safeParse({ ...base, unit_type_id: '' }).success).toBe(false);
  });
});

describe('unit debt form', () => {
  const schema = createUnitDebtSchema(t);
  it('takes an amount with up to 2 decimals, below the column\'s limit', () => {
    expect(schema.safeParse({ debit_amount: '1,250.50' }).success).toBe(true);
    expect(schema.safeParse({ debit_amount: '-30' }).success).toBe(true);
    expect(schema.safeParse({ debit_amount: '' }).success).toBe(false);
    expect(schema.safeParse({ debit_amount: '1.234' }).success).toBe(false);
    expect(schema.safeParse({ debit_amount: '1000000000000' }).success).toBe(false);
  });
});
