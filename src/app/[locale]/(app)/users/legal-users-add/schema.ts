import { z } from 'zod';
import { EGYPTIAN_MOBILE_PATTERN } from '@/src/lib/phone';

/** `legal_employees.full_name` is a VARCHAR(255). */
export const FULL_NAME_MAX_LENGTH = 255;

/**
 * Letters of any script (Arabic diacritics included) and spaces, with at
 * least one letter: no digits, tags, or punctuation (QA CRM-078).
 */
const PERSON_NAME_PATTERN = /^(?=.*\p{L})[\p{L}\p{M} ]+$/u;

export const FULL_NAME_MESSAGE = 'Full name may contain only letters and spaces';
export const MOBILE_MESSAGE =
  'Enter an Egyptian mobile number: 11 digits starting with 010, 011, 012, or 015';

// An empty field shows only "required" (`abort`): the Form lists every message.
export const legalEmployeeSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(1, { error: 'Full name is required', abort: true })
    .max(
      FULL_NAME_MAX_LENGTH,
      `Full name must be at most ${FULL_NAME_MAX_LENGTH} characters`,
    )
    .regex(PERSON_NAME_PATTERN, FULL_NAME_MESSAGE),
  mobile_number: z
    .string()
    .trim()
    .min(1, { error: 'Mobile number is required', abort: true })
    .regex(EGYPTIAN_MOBILE_PATTERN, MOBILE_MESSAGE),
});

export type LegalEmployeeFormData = z.infer<typeof legalEmployeeSchema>;
