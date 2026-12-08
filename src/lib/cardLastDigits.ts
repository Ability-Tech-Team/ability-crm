/**
 * A card payment records only the card's last 4 digits, never the full
 * number (PCI DSS). The field keeps digits only and no more than 4, so a
 * card number can't be typed into it.
 */
export const CARD_LAST_DIGITS_LENGTH = 4;

const CARD_LAST_DIGITS = /^\d{4}$/;

/** The field's value as typed: digits only, at most 4. */
export function toCardLastDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, CARD_LAST_DIGITS_LENGTH);
}

export function isCardLastDigits(value: string): boolean {
  return CARD_LAST_DIGITS.test(value);
}
