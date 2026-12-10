/**
 * A day typed the Colombian way (`08/12/2026`, `8-12-2026` or the eight digits
 * a number pad gives) as `AAAA-MM-DD`; `null` while it is not a real day.
 */
export function parseDay(text: string): string | null {
  const parts = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text.trim()) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text.trim());
  if (!parts) return null;
  const [, day = '', month = '', year = ''] = parts;
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  // `30/02` would roll over to March: only a day that stays itself exists.
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}
