/**
 * The Indian mobile rule, in one place.
 *
 * The server normalises what a customer typed, and the form refuses an obviously wrong number
 * before it is sent. Two copies of a validation rule are two copies waiting to disagree, so both
 * sides read this file.
 */

/** The ten national digits of an Indian mobile, or null. Accepts +91, a leading 0, and spaces. */
export function nationalMobile(raw: string): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let national = '';
  if (digits.length === 12 && digits.startsWith('91')) national = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) national = digits.slice(1);
  else if (digits.length === 10) national = digits;
  return /^[6-9]\d{9}$/.test(national) ? national : null;
}

/** The stored form, +91XXXXXXXXXX, or null when it is not an Indian mobile. */
export function normalizeIndianMobile(raw: string): string | null {
  const national = nationalMobile(raw);
  return national ? `+91${national}` : null;
}
