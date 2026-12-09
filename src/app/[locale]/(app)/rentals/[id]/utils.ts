import type { SelectOption } from '@/src/components/ui/Select';
import type { DropdownOption } from '@/src/types/dropdowns';

/**
 * The Invoice Type options of a rental: the project's invoice types marked
 * Rental (`rental_invoice_types`), by their real IDs. The API refuses any
 * other type, so there is no fallback: an empty list means none is set up.
 */
export function rentalInvoiceTypeOptions(
  types: DropdownOption[] | undefined,
): SelectOption[] {
  return (types ?? []).map((type) => ({
    value: String(type.id),
    label: type.name,
  }));
}

/**
 * Checkout and Terminate: a penalty is invoiced, so one above 0 needs an
 * invoice type. Returns the message under `invoice_type`, or nothing.
 */
export function penaltyInvoiceTypeErrors(
  values: Record<string, string>,
  message: string,
): Record<string, string> {
  const penaltyAmount = Number(values.penalty_amount || 0);
  return penaltyAmount > 0 && !values.invoice_type?.trim()
    ? { invoice_type: message }
    : {};
}
