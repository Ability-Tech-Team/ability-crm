import { describe, expect, it } from 'vitest';
import { isCardLastDigits, toCardLastDigits } from './cardLastDigits';

describe('toCardLastDigits', () => {
  it('keeps digits only', () => {
    expect(toCardLastDigits('49.99')).toBe('4999');
    expect(toCardLastDigits('12ab')).toBe('12');
    expect(toCardLastDigits(' 1 2 ')).toBe('12');
    expect(toCardLastDigits('abcd')).toBe('');
  });

  it('never keeps more than 4 digits', () => {
    expect(toCardLastDigits('12345')).toBe('1234');
    expect(toCardLastDigits('4111 1111 1111 1111')).toHaveLength(4);
  });
});

describe('isCardLastDigits', () => {
  it('takes exactly 4 digits', () => {
    expect(isCardLastDigits('1234')).toBe(true);
    expect(isCardLastDigits('0000')).toBe(true);
  });

  it('refuses anything else', () => {
    expect(isCardLastDigits('')).toBe(false);
    expect(isCardLastDigits('123')).toBe(false);
    expect(isCardLastDigits('12345')).toBe(false);
    expect(isCardLastDigits('49.99')).toBe(false);
    expect(isCardLastDigits('12a4')).toBe(false);
  });
});
