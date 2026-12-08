import { describe, expect, it } from 'vitest';
import { ID_TYPE_NATIONAL_ID, ID_TYPE_PASSPORT } from '@/src/lib/identity';
import { NATIONAL_ID_MESSAGE } from './schema';
import type { LocalRelative } from './types';
import { validateDynamicEntries } from './validation';

function relative(values: Partial<LocalRelative>): LocalRelative {
  return {
    id: 'r1',
    customer_name: 'Relative One',
    idType: String(ID_TYPE_NATIONAL_ID),
    idNumber: '29001010100015',
    gender: '',
    email: '',
    phone: '',
    relation: '',
    attachments: [],
    ...values,
  };
}

describe('validateDynamicEntries national IDs', () => {
  it('accepts a relative with a valid national ID', () => {
    expect(validateDynamicEntries([relative({})], [])).toBeNull();
  });

  it('refuses a relative with an invalid national ID', () => {
    expect(
      validateDynamicEntries(
        [relative({}), relative({ idNumber: '12345678' })],
        [],
      ),
    ).toBe(`Relative #2: ${NATIONAL_ID_MESSAGE}`);
  });

  it('leaves a passport number to the backend', () => {
    expect(
      validateDynamicEntries(
        [relative({ idType: String(ID_TYPE_PASSPORT), idNumber: 'A1234567' })],
        [],
      ),
    ).toBeNull();
  });
});
