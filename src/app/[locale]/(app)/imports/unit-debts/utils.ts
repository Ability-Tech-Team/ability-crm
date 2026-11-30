import type { UnitDebtEntryValues } from './schema';

export const UNIT_DEBT_ENTRY_INITIAL_VALUES: UnitDebtEntryValues = {
  unit_number: '',
  sub_project_code: '',
  debit_amount: '',
};

// The amount's rules are the Units screen's too (src/lib/unitFields.ts).
export { debitAmountProblem, parseDebitAmount } from '@/src/lib/unitFields';
