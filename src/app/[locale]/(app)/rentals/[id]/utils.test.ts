import { describe, expect, it } from 'vitest';
import { penaltyInvoiceTypeErrors, rentalInvoiceTypeOptions } from './utils';

describe('rentalInvoiceTypeOptions', () => {
  it('offers nothing when the project has no rental invoice types', () => {
    // QA CRM-077: the page used to offer Amer CRM's IDs 1-3 here, which the
    // API refuses (1 is Maintenance in Ability CRM's database).
    expect(rentalInvoiceTypeOptions(undefined)).toEqual([]);
    expect(rentalInvoiceTypeOptions([])).toEqual([]);
  });

  it('keeps each rental type by its real ID, in order', () => {
    expect(
      rentalInvoiceTypeOptions([
        { id: 14, name: 'Rental daily fees' },
        { id: 16, name: 'Security Deposit' },
      ]),
    ).toEqual([
      { value: '14', label: 'Rental daily fees' },
      { value: '16', label: 'Security Deposit' },
    ]);
  });
});

describe('penaltyInvoiceTypeErrors', () => {
  const message = 'Choose the invoice type for the penalty';

  it('passes without a penalty', () => {
    expect(penaltyInvoiceTypeErrors({ invoice_type: '' }, message)).toEqual({});
    expect(
      penaltyInvoiceTypeErrors({ penalty_amount: '', invoice_type: '' }, message),
    ).toEqual({});
    expect(
      penaltyInvoiceTypeErrors({ penalty_amount: '0', invoice_type: '' }, message),
    ).toEqual({});
  });

  it('passes a penalty with an invoice type', () => {
    expect(
      penaltyInvoiceTypeErrors(
        { penalty_amount: '250', invoice_type: '14' },
        message,
      ),
    ).toEqual({});
  });

  it('refuses a penalty without an invoice type', () => {
    expect(
      penaltyInvoiceTypeErrors({ penalty_amount: '250', invoice_type: '' }, message),
    ).toEqual({ invoice_type: message });
    expect(
      penaltyInvoiceTypeErrors({ penalty_amount: '250' }, message),
    ).toEqual({ invoice_type: message });
  });
});
