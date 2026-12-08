/**
 * Mobile numbers as the backend accepts them: it stores one form (Egyptian
 * mobiles as `01012345678`, foreign numbers as `+<digits>`) and normalizes
 * any spelling, so `+20 101 234 5678`, `00201012345678`, `201012345678`, and
 * `1012345678` are all the same number. The browser only rejects input that
 * can't be a phone number; the backend answers 400 for the rest.
 */
const PHONE_CHARACTERS = /^\+?[\d\s\-().]+$/;
const MIN_DIGITS = 8;
const MAX_DIGITS = 15;

export const PHONE_INPUT_MAX_LENGTH = 20;

/**
 * An Egyptian mobile as the backend stores it: 11 digits, 010, 011, 012, or
 * 015 then 8 digits (`EGYPT_MOBILE` in the backend's
 * `libs/core/src/common/utils/customer-identity.util.ts`).
 */
export const EGYPTIAN_MOBILE_PATTERN = /^01[0125]\d{8}$/;

export function isEgyptianMobile(value: string): boolean {
  return EGYPTIAN_MOBILE_PATTERN.test(value.trim());
}

export function isAcceptablePhoneInput(value: string): boolean {
  const trimmed = value.trim();

  if (!PHONE_CHARACTERS.test(trimmed)) {
    return false;
  }

  const digits = trimmed.replace(/\D/g, '').replace(/^00/, '');
  return digits.length >= MIN_DIGITS && digits.length <= MAX_DIGITS;
}
