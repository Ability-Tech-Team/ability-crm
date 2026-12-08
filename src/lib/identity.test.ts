import { describe, expect, it } from 'vitest';
import { isValidNationalId } from './identity';

const today = new Date(2026, 11, 7);

describe('isValidNationalId', () => {
  it('accepts valid national IDs', () => {
    // 2 900101 01 0001 5: born 1990-01-01 in Cairo.
    expect(isValidNationalId('29001010100015', today)).toBe(true);
    // Born abroad (governorate 88).
    expect(isValidNationalId('29001018800015', today)).toBe(true);
    // Born 2005-02-28 (century 3).
    expect(isValidNationalId('30502282100013', today)).toBe(true);
    // Surrounding spaces are ignored, as the backend trims.
    expect(isValidNationalId(' 29001010100015 ', today)).toBe(true);
  });

  it('accepts a birth date of today, not tomorrow', () => {
    expect(isValidNationalId('32612070100011', today)).toBe(true);
    expect(isValidNationalId('32612080100011', today)).toBe(false);
  });

  it('refuses anything that is not 14 digits', () => {
    expect(isValidNationalId('12345678', today)).toBe(false);
    expect(isValidNationalId('2900101010001', today)).toBe(false);
    expect(isValidNationalId('290010101000150', today)).toBe(false);
    expect(isValidNationalId('2900101010001A', today)).toBe(false);
    expect(isValidNationalId('', today)).toBe(false);
  });

  it('refuses a century other than 2 or 3', () => {
    expect(isValidNationalId('19001010100015', today)).toBe(false);
    expect(isValidNationalId('49001010100015', today)).toBe(false);
  });

  it('refuses a birth date that does not exist', () => {
    expect(isValidNationalId('29013010100015', today)).toBe(false);
    expect(isValidNationalId('29000010100015', today)).toBe(false);
    expect(isValidNationalId('29002300100015', today)).toBe(false);
    expect(isValidNationalId('29001000100015', today)).toBe(false);
  });

  it('refuses a future birth date', () => {
    expect(isValidNationalId('39912310100015', today)).toBe(false);
  });

  it('refuses an unknown governorate', () => {
    expect(isValidNationalId('29001019900015', today)).toBe(false);
    expect(isValidNationalId('29001010500015', today)).toBe(false);
  });
});
