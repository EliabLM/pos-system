/**
 * NIT (CC-POS-24): una sola forma de guardarlo y compararlo, la misma en el
 * formulario de onboarding y en el servidor. Sin puntos ni espacios, con el
 * guion antes del dígito de verificación si lo trae:
 * `900.123.456-7` → `900123456-7`. La migración
 * `20261206010000_nit_unico_por_negocio` aplica la misma regla a los datos viejos.
 */

export const NIT_DUPLICATE_MESSAGE = 'Ya existe un negocio registrado con ese NIT';

// Variantes tipográficas del guion (‐ ‑ ‒ – — − ﹣ －) que llegan al pegar.
const DASHES = /[‐-―−﹣－]/g;
const SEPARATORS = /[\s.]/g;

export function normalizeNit(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const nit = raw.replace(DASHES, '-').replace(SEPARATORS, '');
  return nit === '' ? null : nit;
}
