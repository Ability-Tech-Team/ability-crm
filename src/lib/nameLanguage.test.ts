import { describe, expect, it } from 'vitest';
import { isNameInLanguage } from './nameLanguage';

describe('isNameInLanguage', () => {
  it("refuses QA's swapped names (CRM-015)", () => {
    expect(isNameInLanguage('قسم اختبار', 'en')).toBe(false);
    expect(isNameInLanguage('QA test dept', 'ar')).toBe(false);
  });

  it.each([
    'QA test dept',
    'Sales & Marketing',
    'Tower 3 (North)',
    "Al-Ahly Co. / Owner's Office, 2",
    '  Finance  ',
  ])('accepts the English name %j', (name) => {
    expect(isNameInLanguage(name, 'en')).toBe(true);
  });

  it.each([
    'قسم اختبار',
    'مُحاسبة',
    'برج ٣',
    'برج 3 (شمال)',
    'المبيعات، والتسويق',
    'إدارة - الشؤون القانونية',
  ])('accepts the Arabic name %j', (name) => {
    expect(isNameInLanguage(name, 'ar')).toBe(true);
  });

  it.each(['<b>x</b>', '123', 'Finance قسم', 'Café', 'R@D', '---'])(
    'refuses the English name %j',
    (name) => {
      expect(isNameInLanguage(name, 'en')).toBe(false);
    },
  );

  it.each(['قسم IT', '<b>قسم</b>', '٣٣', 'قسم@'])(
    'refuses the Arabic name %j',
    (name) => {
      expect(isNameInLanguage(name, 'ar')).toBe(false);
    },
  );

  it('leaves an empty name to the required check', () => {
    expect(isNameInLanguage('', 'en')).toBe(true);
    expect(isNameInLanguage('   ', 'ar')).toBe(true);
  });
});
