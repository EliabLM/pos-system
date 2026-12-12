export const NIT_DUPLICATE_MESSAGE = 'Ya existe un negocio registrado con ese NIT';

const DASHES = /[‐-―−﹣－]/g;
const SEPARATORS = /[\s.]/g;

export function normalizeNit(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const nit = raw.replace(DASHES, '-').replace(SEPARATORS, '');
  return nit === '' ? null : nit;
}
