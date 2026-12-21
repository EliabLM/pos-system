import { unwrap } from '@pos/api-client';
import type { StockMovementsReport } from '@pos/dto-types';

import { time } from '@/features/audit/format';
import { api } from '@/features/session/app-session';
import { BarChart } from '@/ui/charts';
import { ReportList, Section, Stat, Stats, type ListRow, type Tone } from '../blocks';
import { count, integer, sumOf } from '../format';
import { dayLabel, shortDay, todayKey, type ReportDays } from '../report-range';
import { defineReport } from '../report-screen';
import { units } from './labels';

type Movement = StockMovementsReport['data'][number];

const CHART_DAYS = 30;
const DAY_MS = 86_400_000;

const TYPES: Record<Movement['type'], { text: string; tone: Tone; sign: string; valueTone?: Tone }> = {
  IN: { text: 'Entrada', tone: 'positive', sign: '+', valueTone: 'positive' },
  OUT: { text: 'Salida', tone: 'negative', sign: '-', valueTone: 'negative' },
  ADJUSTMENT: { text: 'Ajuste', tone: 'neutral', sign: '' },
};

const colombiaDay = (date: string) => todayKey(new Date(date));
const movementsCount = (total: number) => count(total, 'movimiento', 'movimientos');

function dailyTotals(movements: readonly Movement[]) {
  const byDay = new Map<string, Movement[]>();
  for (const movement of movements) {
    const day = colombiaDay(movement.date);
    byDay.set(day, [...(byDay.get(day) ?? []), movement]);
  }
  const days = [...byDay].sort(([a], [b]) => a.localeCompare(b)).slice(-CHART_DAYS);
  const spansYears = new Set(days.map(([day]) => day.slice(0, 4))).size > 1;
  const totalOf = (rows: readonly Movement[], type: Movement['type']) =>
    sumOf(rows.filter((row) => row.type === type), (row) => Math.abs(row.quantity));
  return {
    labels: days.map(([day]) => (spansYears ? dayLabel(day) : shortDay(day))),
    in: days.map(([, rows]) => totalOf(rows, 'IN')),
    out: days.map(([, rows]) => totalOf(rows, 'OUT')),
    adjustment: days.map(([, rows]) => totalOf(rows, 'ADJUSTMENT')),
  };
}

function dailyAverage(total: number, { from, to }: ReportDays): string {
  const average = total / ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1);
  if (average >= 1) return movementsCount(Math.round(average));
  if (average < 0.1) return '<0,1 movimientos';
  return `${average.toLocaleString('es-CO', { maximumFractionDigits: 1 })} movimientos`;
}

const movementRow = (movement: Movement): ListRow => {
  const { text, tone, sign, valueTone } = TYPES[movement.type];
  return {
    key: movement.movementId,
    title: movement.productName,
    detail: [
      `${dayLabel(colombiaDay(movement.date))} a las ${time.format(new Date(movement.date))}`,
      `Por: ${movement.userName}`,
      movement.reason && `Razón: ${movement.reason}`,
    ]
      .filter(Boolean)
      .join(' · '),
    badge: { text, label: text, tone },
    value: `${sign}${units(movement.quantity)}`,
    ...(valueTone ? { valueTone } : {}),
    note: `${integer(movement.previousStock)} → ${integer(movement.newStock)}`,
  };
};

function Content({ data: { summary, data }, query }: { data: StockMovementsReport; query: ReportDays }) {
  const daily = dailyTotals(data);
  const balance = summary.totalIn - summary.totalOut;
  const truncated = data.length < summary.totalMovements;
  return (
    <>
      <Stats>
        <Stat wide label="Total movimientos" value={movementsCount(summary.totalMovements)} />
        <Stat label="Entradas" value={units(summary.totalIn)} tone="positive" />
        <Stat label="Salidas" value={units(summary.totalOut)} tone="negative" />
        <Stat wide label="Ajustes" value={units(summary.totalAdjustments)} />
      </Stats>
      <Section title="Tendencia de movimientos" description="Distribución de movimientos por tipo en el período seleccionado">
        <BarChart
          labels={daily.labels}
          series={[
            { name: 'Entradas', color: 'green', values: daily.in },
            { name: 'Salidas', color: 'red', values: daily.out },
            { name: 'Ajustes', color: 'blue', values: daily.adjustment },
          ]}
          formatValue={integer}
          formatAxis={integer}
          accessibilityLabel="Gráfica de la tendencia de movimientos"
        />
      </Section>
      <Section
        title="Movimientos recientes"
        description={`Últimos movimientos de inventario registrados${
          truncated
            ? `. El gráfico y la exportación usan los ${integer(data.length)} más recientes; el resumen cuenta todos`
            : ''
        }`}
        aside={truncated ? `${integer(data.length)} de ${integer(summary.totalMovements)}` : movementsCount(data.length)}>
        <ReportList ranked={false} seeAll={(total) => `Ver los ${movementsCount(total)}`} rows={data.map(movementRow)} />
      </Section>
      <Stats>
        <Stat
          label="Balance neto"
          value={`${balance > 0 ? '+' : ''}${units(balance)}`}
          note="Entradas - Salidas"
        />
        <Stat
          lines={2}
          label="Promedio diario"
          value={dailyAverage(summary.totalMovements, query)}
          note="Movimientos por día"
        />
      </Stats>
    </>
  );
}

export const inventoryMovements = defineReport<StockMovementsReport>({
  slug: 'inventory-movements',
  title: 'Movimientos de inventario',
  description: 'Historial completo de entradas, salidas y ajustes de inventario',
  store: false,
  read: (query) => unwrap(api.GET('/api/v1/reports/inventory/movements', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/inventory/movements/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ summary }) => summary.totalMovements === 0,
  Content,
});
