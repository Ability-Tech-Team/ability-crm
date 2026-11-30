import type { UpdateOwnershipDto } from '@/src/services/customers';
import type {
  CustomerUnit,
  OwnershipHistory,
  Unit,
  UpdateUnitPayload,
} from '@/src/services/units';
import type { UnitEditValues } from './schema';

/** An ownership row as the edit form sees it, current or ended. */
export type OwnershipEditTarget = {
  /** `customer_unit_id` for a current row, `ownership_history[].id` for an ended one. */
  id: number;
  customerName: string;
  contractNumber: string | null;
  fmContractNumber: string | null;
  ownerTypeId: number | null;
  startDate: string | null;
  signDate: string | null;
  endDate: string | null;
  /** Only an ended ownership's end date can be corrected. */
  isEnded: boolean;
  /** Only an owner ownership takes an owner type. */
  hasOwnerType: boolean;
};

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/;

/** A `YYYY-MM-DD` value for a date input, from an API date or timestamp. */
export function toDateInput(value: string | null | undefined): string {
  return value ? (DATE_PREFIX.exec(value)?.[1] ?? '') : '';
}

export function toPositiveInt(value: string | number | null | undefined) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function ownershipTargetFromCustomerUnit(
  row: CustomerUnit,
): OwnershipEditTarget | null {
  const id = toPositiveInt(row.customer_unit_id);

  if (id === null) return null;

  return {
    id,
    customerName: row.customer_name,
    contractNumber: row.contract_number ?? null,
    fmContractNumber: row.fm_contract_number ?? null,
    ownerTypeId: row.owner_type_id ?? null,
    startDate: row.start_date ?? null,
    signDate: row.sign_date ?? null,
    endDate: row.end_date ?? null,
    isEnded: false,
    hasOwnerType: row.owner_type_id != null || Boolean(row.owner_type_name),
  };
}

export function ownershipTargetFromHistory(
  row: OwnershipHistory,
): OwnershipEditTarget | null {
  const id = toPositiveInt(row.id);

  if (id === null) return null;

  return {
    id,
    customerName: row.customer_name,
    contractNumber: row.contract ?? null,
    fmContractNumber: null,
    ownerTypeId: null,
    startDate: null,
    signDate: row.sign_date ?? null,
    endDate: row.end_date ?? null,
    isEnded: row.is_active !== 1 || Boolean(row.end_date),
    hasOwnerType: false,
  };
}

export function getOwnershipInitialValues(
  target: OwnershipEditTarget,
): Record<string, string> {
  return {
    contract_number: target.contractNumber ?? '',
    fm_contract_number: target.fmContractNumber ?? '',
    owner_type_id: target.ownerTypeId ? String(target.ownerTypeId) : '',
    start_date: toDateInput(target.startDate),
    sign_date: toDateInput(target.signDate),
    end_date: toDateInput(target.endDate),
  };
}

/**
 * Only the fields that changed. The backend rejects an owner type on a
 * non-owner ownership and an end date on an open one, so those fields are
 * only sent where they apply. An empty result means there is nothing to save.
 */
export function buildOwnershipUpdatePayload(
  values: Record<string, string>,
  target: OwnershipEditTarget,
): UpdateOwnershipDto {
  const initial = getOwnershipInitialValues(target);
  const changed = (name: string) =>
    (values[name] ?? '').trim() !== '' &&
    (values[name] ?? '').trim() !== initial[name];
  const payload: UpdateOwnershipDto = {};

  if (changed('contract_number')) {
    payload.contract_number = values.contract_number.trim();
  }
  if (changed('fm_contract_number')) {
    payload.fm_contract_number = values.fm_contract_number.trim();
  }
  if (target.hasOwnerType && changed('owner_type_id')) {
    const ownerTypeId = toPositiveInt(values.owner_type_id);
    if (ownerTypeId !== null) payload.owner_type_id = ownerTypeId;
  }
  if (changed('start_date')) payload.start_date = values.start_date;
  if (changed('sign_date')) payload.sign_date = values.sign_date;
  if (target.isEnded && changed('end_date')) payload.end_date = values.end_date;

  return payload;
}

// ── Editing the unit ────────────────────────────────────────

const text = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value);
const flag = (value: number | null | undefined): string =>
  value === 1 ? '1' : '0';

/** The edit form's values, from the unit as loaded. */
export function getUnitEditInitialValues(unit: Unit): UnitEditValues {
  const specs = unit.unit_specifications;
  return {
    unit_type_id: text(specs?.unit_type_id || ''),
    total_area: text(specs?.total_area),
    floor: text(specs?.floor),
    address: text(specs?.address),
    room_no: text(specs?.room_no),
    path_room_no: text(specs?.path_room_no),
    living_room_no: text(specs?.living_room_no),
    balcony_no: text(specs?.balcony_no),
    delivery_date: toDateInput(unit.delivery_date),
    contracting_date: toDateInput(unit.contracting_date),
    notes: text(unit.notes),
    is_furnished: flag(specs?.is_furnished),
    is_broker: flag(unit.is_broker),
  };
}

const SPEC_COUNTS = [
  'floor',
  'room_no',
  'path_room_no',
  'living_room_no',
  'balcony_no',
] as const;

/**
 * The update body: only what changed, a blank optional field as null (the
 * API then clears it). Null when nothing changed.
 */
export function buildUnitUpdatePayload(
  unit: Unit,
  values: UnitEditValues,
): UpdateUnitPayload | null {
  const before = getUnitEditInitialValues(unit);
  const changed = (key: keyof UnitEditValues) =>
    (values[key] ?? '').trim() !== (before[key] ?? '').trim();
  const blankOr = <T>(value: string | undefined, read: (text: string) => T) => {
    const trimmed = value?.trim() ?? '';
    return trimmed ? read(trimmed) : null;
  };

  const specs: NonNullable<UpdateUnitPayload['unit_specifications']> = {};
  if (changed('unit_type_id')) specs.unit_type_id = Number(values.unit_type_id);
  if (changed('total_area')) specs.total_area = Number(values.total_area.trim());
  if (changed('address')) specs.address = blankOr(values.address, (v) => v);
  for (const key of SPEC_COUNTS) {
    if (changed(key)) specs[key] = blankOr(values[key], (v) => Number.parseInt(v, 10));
  }
  if (changed('is_furnished')) specs.is_furnished = values.is_furnished === '1' ? 1 : 0;

  const payload: UpdateUnitPayload = {};
  if (changed('notes')) payload.notes = blankOr(values.notes, (v) => v);
  if (changed('delivery_date')) payload.delivery_date = blankOr(values.delivery_date, (v) => v);
  if (changed('contracting_date')) {
    payload.contracting_date = blankOr(values.contracting_date, (v) => v);
  }
  if (changed('is_broker')) payload.is_broker = values.is_broker === '1' ? 1 : 0;
  if (Object.keys(specs).length > 0) payload.unit_specifications = specs;

  if (Object.keys(payload).length === 0) return null;
  return {
    ...payload,
    unit_id: unit.unit_id ?? unit.id,
    project_id: unit.project_id,
  };
}
