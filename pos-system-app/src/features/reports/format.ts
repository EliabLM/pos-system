const whole = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const upToOneDecimal = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });

export const integer = (value: number) => whole.format(value);

export const percent = (value: number) => `${oneDecimal.format(value)} %`;

export const count = (value: number, one: string, many: string) => `${integer(value)} ${value === 1 ? one : many}`;

export function compactPrice(value: number): string {
  const size = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (size >= 999_500) return `${sign}$${upToOneDecimal.format(size / 1_000_000)} M`;
  if (size >= 1_000) return `${sign}$${integer(size / 1_000)} mil`;
  return `${sign}$${integer(size)}`;
}

export const sumOf = <Row,>(rows: readonly Row[], pick: (row: Row) => number) =>
  rows.reduce((total, row) => total + pick(row), 0);
