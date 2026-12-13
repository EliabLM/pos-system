const written = (text: string) => text.normalize('NFC').trim().toLocaleLowerCase('es');

export const foldName = (text: string): string =>
  written(text).normalize('NFD').replace(/[̀́̈]/g, '').normalize('NFC');

export function matchByName<T extends { name: string }>(items: T[], wanted: string): T[] {
  const exact = items.filter((item) => written(item.name) === written(wanted));
  if (exact.length > 0) return exact;
  const folded = items.filter((item) => foldName(item.name) === foldName(wanted));
  return folded.length > 0 ? folded : items.filter((item) => foldName(item.name).includes(foldName(wanted)));
}
