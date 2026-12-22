'use client';

import React from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PieLegend } from '@/components/charts/pie-legend';
import { formatProfitLossMoney } from './profit-loss-money';

export interface TrendPoint {
  period: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
}

type TrendKey = Exclude<keyof TrendPoint, 'period'>;

export const TREND_SERIES: { key: TrendKey; name: string; color: string }[] = [
  { key: 'revenue', name: 'Ingresos', color: 'hsl(220, 90%, 56%)' },
  { key: 'cogs', name: 'Costo', color: 'hsl(0 84% 60%)' },
  { key: 'grossProfit', name: 'Ganancia bruta', color: 'hsl(142 76% 36%)' },
  { key: 'operatingExpenses', name: 'Gastos de operación', color: 'hsl(0 72% 40%)' },
  { key: 'netProfit', name: 'Ganancia neta', color: 'hsl(226 70% 30%)' },
];

const color = (key: TrendKey): string => TREND_SERIES.find((series) => series.key === key)?.color ?? '';

export function trendYDomain(data: TrendPoint[]): [number, 'auto'] {
  const lowest = Math.min(0, ...data.flatMap((point) => TREND_SERIES.map((series) => point[series.key])));
  return [lowest, 'auto'];
}

const compact = new Intl.NumberFormat('es-CO', { notation: 'compact', compactDisplay: 'short' });

export function ProfitLossTrendLegend(): React.ReactElement {
  return <PieLegend items={TREND_SERIES.map(({ name, color: swatch }) => ({ name, color: swatch }))} />;
}

interface TooltipRow {
  payload?: TrendPoint;
}

export function TrendTooltip({ active, payload }: { active?: boolean; payload?: TooltipRow[] }): React.ReactElement | null {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="max-w-60 rounded-lg border bg-background p-3 shadow-lg">
      <p className="mb-2 text-sm font-semibold">{point.period}</p>
      <div className="space-y-1 text-xs">
        {TREND_SERIES.map((series) => (
          <div key={series.key} className="flex items-center justify-between gap-4">
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: series.color }} aria-hidden="true" />
              <span className="[overflow-wrap:anywhere]">{series.name}</span>
            </span>
            <span className="shrink-0 font-medium">{formatProfitLossMoney(point[series.key])}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProfitLossTrendPlot({
  data,
  width,
  height,
}: {
  data: TrendPoint[];
  width?: number;
  height?: number;
}): React.ReactElement {
  return (
    <ComposedChart data={data} width={width} height={height} data-testid="trend-chart">
      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
      <XAxis dataKey="period" tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
      <YAxis
        domain={trendYDomain(data)}
        tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
        tickFormatter={(value: number) => compact.format(value)}
      />
      <ReferenceLine y={0} stroke="var(--muted-foreground)" />
      <Tooltip content={<TrendTooltip />} />
      <Bar dataKey="cogs" fill={color('cogs')} fillOpacity={0.6} name="Costo" isAnimationActive={false} />
      <Area
        type="monotone"
        dataKey="revenue"
        stroke={color('revenue')}
        fill={color('revenue')}
        fillOpacity={0.3}
        strokeWidth={2}
        name="Ingresos"
        isAnimationActive={false}
      />
      <Area
        type="monotone"
        dataKey="grossProfit"
        stroke={color('grossProfit')}
        fill={color('grossProfit')}
        fillOpacity={0.2}
        strokeWidth={2}
        name="Ganancia bruta"
        isAnimationActive={false}
      />
      <Line
        type="monotone"
        dataKey="operatingExpenses"
        stroke={color('operatingExpenses')}
        strokeWidth={2}
        strokeDasharray="6 3"
        dot={{ r: 3, fill: color('operatingExpenses') }}
        name="Gastos de operación"
        isAnimationActive={false}
      />
      <Line
        type="monotone"
        dataKey="netProfit"
        stroke={color('netProfit')}
        strokeWidth={3}
        dot={{ r: 4, fill: color('netProfit') }}
        name="Ganancia neta"
        isAnimationActive={false}
      />
    </ComposedChart>
  );
}

export function ProfitLossTrendChart({ data }: { data: TrendPoint[] }): React.ReactElement {
  return (
    <div data-testid="profit-loss-trend" className="min-w-0">
      <ResponsiveContainer width="100%" height={400}>
        <ProfitLossTrendPlot data={data} />
      </ResponsiveContainer>
      <ProfitLossTrendLegend />
    </div>
  );
}
