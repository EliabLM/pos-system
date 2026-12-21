const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

export function niceScale(largest: number, sections: number) {
  if (largest <= 0) return { max: sections, step: 1 };
  const raw = largest / sections;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = (STEPS.find((candidate) => candidate * magnitude >= raw) ?? 10) * magnitude;
  return { max: step * sections, step };
}

const millions = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });

export function shortMoney(value: number) {
  if (value === 0) return '0';
  if (value >= 1000000) return `$${millions.format(value / 1000000)} M`;
  return `$${Math.round(value / 1000)} mil`;
}
