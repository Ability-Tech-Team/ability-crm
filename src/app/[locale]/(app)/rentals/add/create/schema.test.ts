import { describe, expect, it } from 'vitest';
import { ID_TYPE_NATIONAL_ID, ID_TYPE_PASSPORT } from '@/src/lib/identity';
import { createRentalSchema, NATIONAL_ID_MESSAGE } from './schema';

const validForm = {
  rentalCompanyId: '1',
  tenantName: 'QA Two Tenant',
  idType: String(ID_TYPE_NATIONAL_ID),
  idNumber: '29001010100015',
  phone: '01012345678',
  startDate: '2026-12-20',
  endDate: '2026-12-25',
  totalTenants: '1',
};

function idNumberErrors(values: Partial<typeof validForm>): string[] {
  const result = createRentalSchema.safeParse({ ...validForm, ...values });
  if (result.success) return [];
  return result.error.issues
    .filter((issue) => issue.path[0] === 'idNumber')
    .map((issue) => issue.message);
}

describe('createRentalSchema idNumber', () => {
  it('accepts a valid national ID', () => {
    expect(idNumberErrors({})).toEqual([]);
  });

  it('refuses an invalid national ID (CRM-074)', () => {
    expect(idNumberErrors({ idNumber: '12345678' })).toEqual([
      NATIONAL_ID_MESSAGE,
    ]);
    // 14 digits, but month 13.
    expect(idNumberErrors({ idNumber: '29013010100015' })).toEqual([
      NATIONAL_ID_MESSAGE,
    ]);
  });

  it('keeps the 8 to 16 character rule for a passport', () => {
    const passport = String(ID_TYPE_PASSPORT);
    expect(idNumberErrors({ idType: passport, idNumber: 'A1234567' })).toEqual(
      [],
    );
    expect(idNumberErrors({ idType: passport, idNumber: 'A123' })).toEqual([
      'ID number must be between 8 and 16 characters',
    ]);
  });

  it('still requires an ID number', () => {
    expect(idNumberErrors({ idNumber: '  ' })).toEqual([
      'ID number is required',
    ]);
  });
});
