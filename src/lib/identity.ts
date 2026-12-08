/**
 * The backend's ID types (`identificationTypeEnums` in
 * `ability-crm-api/libs/core/src/common/enums/shared.enum.ts`).
 */
export const ID_TYPE_PASSPORT = 1;
export const ID_TYPE_NATIONAL_ID = 2;

const GOVERNORATE_CODES = new Set([
  '01', '02', '03', '04',
  '11', '12', '13', '14', '15', '16', '17', '18', '19',
  '21', '22', '23', '24', '25', '26', '27', '28', '29',
  '31', '32', '33', '34', '35',
  '88',
]);

/**
 * An Egyptian national ID, checked as the backend's customer imports check it
 * (`idNumberProblem` in `libs/core/src/common/utils/customer-identity.util.ts`):
 * C YYMMDD GG SSSS K. The century is 2 (1900s) or 3 (2000s), the birth date
 * must exist and not be after today, and GG is a governorate (88: born
 * abroad).
 */
export function isValidNationalId(
  value: string,
  today: Date = new Date(),
): boolean {
  const id = value.trim();
  if (!/^\d{14}$/.test(id)) return false;
  if (id[0] !== '2' && id[0] !== '3') return false;

  const year = (id[0] === '2' ? 1900 : 2000) + Number(id.slice(1, 3));
  const month = Number(id.slice(3, 5));
  const day = Number(id.slice(5, 7));
  const birthDate = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || birthDate.getUTCDate() !== day) return false;

  const todayUtc = Date.UTC(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  if (birthDate.getTime() > todayUtc) return false;

  return GOVERNORATE_CODES.has(id.slice(7, 9));
}
