const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

export function niceScale(largest: number, sections: number) {
  if (largest <= 0) return { max: sections, step: 1 };
  const raw = largest / sections;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = (STEPS.find((candidate) => candidate * magnitude >= raw) ?? 10) * magnitude;
  return { max: step * sections, step };
}

const oneDecimal = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });

export function shortMoney(value: number) {
  if (value >= 1000000) return `$${oneDecimal.format(value / 1000000)} M`;
  if (value >= 1000) return `$${oneDecimal.format(value / 1000)} mil`;
  return value === 0 ? '0' : `$${oneDecimal.format(value)}`;
}
