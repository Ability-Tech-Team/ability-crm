import { describe, expect, it } from 'vitest';
import {
  FULL_NAME_MESSAGE,
  legalEmployeeSchema,
  MOBILE_MESSAGE,
} from './schema';

const validForm = { full_name: 'QA Two Legal', mobile_number: '01551000071' };

function errors(
  field: keyof typeof validForm,
  value: string,
): string[] {
  const result = legalEmployeeSchema.safeParse({ ...validForm, [field]: value });
  if (result.success) return [];
  return result.error.issues
    .filter((issue) => issue.path[0] === field)
    .map((issue) => issue.message);
}

describe('legalEmployeeSchema full_name', () => {
  it.each(['QA Two Legal', 'أحمد محمد', 'مُحَمَّد علي'])('accepts %j', (name) => {
    expect(errors('full_name', name)).toEqual([]);
  });

  it('sends the name trimmed', () => {
    const result = legalEmployeeSchema.parse({
      ...validForm,
      full_name: '  QA Two Legal  ',
    });
    expect(result.full_name).toBe('QA Two Legal');
  });

  it.each(['QA2 Legal Bad', 'QA2 Legal <b>x</b> 123', 'Abdel-Rahman', 'Dr. Ahmed'])(
    'refuses %j (CRM-078)',
    (name) => {
      expect(errors('full_name', name)).toEqual([FULL_NAME_MESSAGE]);
    },
  );

  it('requires a name, with only that message', () => {
    expect(errors('full_name', '   ')).toEqual(['Full name is required']);
  });

  it('refuses more than 255 characters', () => {
    expect(errors('full_name', 'a'.repeat(256))).toHaveLength(1);
    expect(errors('full_name', 'a'.repeat(255))).toEqual([]);
  });
});

describe('legalEmployeeSchema mobile_number', () => {
  it.each(['01012345678', '01112345678', '01212345678', '01512345678'])(
    'accepts %s',
    (mobile) => {
      expect(errors('mobile_number', mobile)).toEqual([]);
    },
  );

  it.each(['09999999999', '01312345678', '0101234567', '010123456789'])(
    'refuses %s (CRM-078)',
    (mobile) => {
      expect(errors('mobile_number', mobile)).toEqual([MOBILE_MESSAGE]);
    },
  );

  it('requires a mobile, with only that message', () => {
    expect(errors('mobile_number', '')).toEqual(['Mobile number is required']);
  });
});
