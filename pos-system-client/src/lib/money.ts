const copFormat = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatCOP(value: number | string | null | undefined): string {
  const amount = Number(value ?? 0);
  return copFormat.format(Number.isFinite(amount) ? amount : 0);
}
