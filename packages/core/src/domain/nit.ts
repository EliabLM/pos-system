/**
 * NIT (CC-POS-24): one way to store and compare it, the same in the onboarding
 * form of the web, its server action and the API. Without dots or spaces, with
 * the dash before the check digit when it has one: `900.123.456-7` →
 * `900123456-7`. The migration `20261206010000_nit_unico_por_negocio` applied
 * the same rule to the old rows. No dependencies: the form imports it.
 */
export const NIT_DUPLICATE_MESSAGE = 'Ya existe un negocio registrado con ese NIT';

// Typographic variants of the dash (‐ ‑ ‒ – — − ﹣ －) that arrive when pasting.
const DASHES = /[‐-―−﹣－]/g;
const SEPARATORS = /[\s.]/g;

export function normalizeNit(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const nit = raw.replace(DASHES, '-').replace(SEPARATORS, '');
  return nit === '' ? null : nit;
}
