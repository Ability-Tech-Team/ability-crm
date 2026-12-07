import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createComplaintSchema, localIsoDate } from './schema';

const validForm = {
  details: 'Water leak in the kitchen',
  type_id: '1',
  status_id: '1',
  contact_channel_id: '1',
  complain_date: '2026-12-07',
};

function complainDateErrors(complainDate: string): string[] {
  const result = createComplaintSchema.safeParse({
    ...validForm,
    complain_date: complainDate,
  });
  if (result.success) return [];
  return result.error.issues
    .filter((issue) => issue.path[0] === 'complain_date')
    .map((issue) => issue.message);
}

describe('localIsoDate', () => {
  it('gives the local calendar date, not the UTC one', () => {
    // Built from local fields, so the expected day holds in any time zone.
    expect(localIsoDate(new Date(2026, 11, 7, 0, 30))).toBe('2026-12-07');
    expect(localIsoDate(new Date(2026, 11, 7, 23, 30))).toBe('2026-12-07');
    expect(localIsoDate(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01');
  });
});

describe('createComplaintSchema complain_date', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 12, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts today and past dates', () => {
    expect(complainDateErrors('2026-12-07')).toEqual([]);
    expect(complainDateErrors('2026-12-06')).toEqual([]);
    expect(complainDateErrors('2025-01-01')).toEqual([]);
  });

  it('rejects a future date', () => {
    expect(complainDateErrors('2026-12-08')).toEqual([
      'Complaint date cannot be in the future',
    ]);
    expect(complainDateErrors('2030-01-01')).toEqual([
      'Complaint date cannot be in the future',
    ]);
  });

  it('checks the day at validation time, not when the module loaded', () => {
    expect(complainDateErrors('2026-12-08')).not.toEqual([]);
    vi.setSystemTime(new Date(2026, 11, 8, 0, 1));
    expect(complainDateErrors('2026-12-08')).toEqual([]);
  });

  it('still requires a date', () => {
    expect(complainDateErrors('')).toContain('Complaint date is required');
  });
});
