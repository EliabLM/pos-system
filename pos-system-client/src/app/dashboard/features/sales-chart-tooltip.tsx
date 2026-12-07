import type { ReactNode } from 'react';

/**
 * Format currency values for display
 * @param value - Numeric value to format
 * @returns Formatted currency string (e.g., "$1,234.56")
 */
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

interface SalesChartTooltipProps {
  active?: boolean;
  label?: ReactNode;
  payload?: ReadonlyArray<{ dataKey?: unknown; value?: unknown; color?: string }>;
}

/**
 * Custom tooltip component for the dashboard sales chart
 */
export function SalesChartTooltip({
  active,
  payload,
  label,
}: SalesChartTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div className="rounded-lg border bg-background p-3 shadow-md">
      <p className="font-medium text-sm mb-2">{label}</p>
      {payload.map((entry, index) => (
        <div key={index} className="flex items-center gap-2 text-sm">
          <div
            className="w-3 h-3 rounded-sm"
            style={{ backgroundColor: entry.color }}
            aria-hidden="true"
          />
          <span className="text-muted-foreground">
            {entry.dataKey === 'sales' ? 'Periodo actual' : 'Periodo anterior'}:
          </span>
          <span className="font-semibold tabular-nums">
            {formatCurrency(entry.value as number)}
          </span>
        </div>
      ))}
    </div>
  );
}
