/** Pesos as the web writes them: no cents. */
export const money = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Date and time in the business's time zone, as the web shows them. */
export const dateTime = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

/**
 * An amount typed the Colombian way (`40.000` or `40.000,50`, with or without
 * `$`); `null` when it is not one.
 */
export function parseAmount(text: string): number | null {
  const plain = text.replace(/[$\s.]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  return Number(plain);
}
