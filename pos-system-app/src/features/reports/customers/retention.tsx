import { unwrap } from '@pos/api-client';
import type { CustomerActivityReport, CustomerCohortsReport, CustomerRetentionReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { LineChart } from '@/ui/charts';
import type { SeriesColor } from '@/ui/theme';
import { Bars, ReportList, Section, Stat, Stats } from '../blocks';
import { count, integer, percent } from '../format';
import { monthLabel, todayKey } from '../report-range';
import { defineReport } from '../report-screen';
import { customers } from './shared';

interface RetentionData {
  retention: CustomerRetentionReport;
  activity: CustomerActivityReport['data'];
  cohorts: CustomerCohortsReport['data'];
}

const COLORS: readonly SeriesColor[] = ['green', 'blue', 'orange', 'red', 'gray'];
const COHORTS = 6;
const MONTHS = 6;

const upToTwoDecimals = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

const rate = (value: number) => `${upToTwoDecimals.format(value)} %`;
const wholeRate = (value: number) => `${integer(value)} %`;
const days = (value: number | null) => (value === null ? 'N/A' : count(Math.round(value), 'día', 'días'));

const elapsed = (cohort: CustomerCohortsReport['data'][number], thisMonth: string) =>
  cohort.retentionByMonth.slice(0, MONTHS).filter((month) => month.calendarMonth <= thisMonth);

function Cohorts({ cohorts }: { cohorts: CustomerCohortsReport['data'] }) {
  const thisMonth = todayKey().slice(0, 7);
  const listed = cohorts.slice(0, COHORTS);
  const longest = listed[listed.length - 1];
  if (!longest) return null;
  return (
    <>
      <Section
        title="Retención por cohorte"
        description={`Cohorte de ${monthLabel(longest.cohortMonth)}: porcentaje de retención en el tiempo`}>
        <LineChart
          points={elapsed(longest, thisMonth).map((month) => ({
            label: monthLabel(month.calendarMonth),
            value: month.retentionRate,
          }))}
          formatAxis={wholeRate}
          axisMax={100}
          formatValue={wholeRate}
          accessibilityLabel="Gráfica de la retención por cohorte"
        />
      </Section>
      <Section
        title="Análisis de cohortes"
        description={`Retención mensual de clientes agrupados por mes de primera compra (últimas ${COHORTS} cohortes)`}
        aside={count(listed.length, 'cohorte', 'cohortes')}>
        <ReportList
          ranked={false}
          rows={listed.map((cohort) => {
            const months = elapsed(cohort, thisMonth);
            const last = months[months.length - 1];
            return {
              key: cohort.cohortMonth,
              title: monthLabel(cohort.cohortMonth),
              detail: [
                customers(cohort.cohortSize),
                ...months.map((month) => `Mes ${month.month}: ${wholeRate(month.retentionRate)}`),
              ].join(' · '),
              value: last ? wholeRate(last.retentionRate) : 'N/A',
              note: last ? `Mes ${last.month}` : undefined,
            };
          })}
        />
      </Section>
    </>
  );
}

function Content({ data: { retention, activity, cohorts } }: { data: RetentionData }) {
  return (
    <>
      <Stats>
        <Stat label="Tasa de retención" value={rate(retention.retentionRate)} tone="positive" />
        <Stat label="Tasa de abandono" value={rate(retention.churnRate)} tone="negative" />
        <Stat label="Clientes activos" value={customers(retention.activeCustomers)} />
        <Stat label="Clientes inactivos" value={customers(retention.inactiveCustomers)} />
        <Stat label="Clientes nuevos" value={integer(retention.newCustomers)} note="En el período seleccionado" />
        <Stat label="Clientes recurrentes" value={integer(retention.returningCustomers)} note="Con múltiples compras" />
        <Stat
          wide
          label="Frecuencia promedio"
          value={days(retention.averageDaysBetweenPurchases)}
          note="Días entre compras"
        />
      </Stats>
      <Section title="Segmentos por actividad" description="Distribución de clientes según recencia de compra">
        <Bars
          rows={activity.map((segment, index) => ({
            key: segment.segment,
            label: segment.segment,
            size: segment.percentage,
            value: percent(segment.percentage),
            color: COLORS[index],
          }))}
        />
      </Section>
      <Section
        title="Detalle de segmentos de actividad"
        description="Clientes clasificados por recencia de última compra">
        <ReportList
          ranked={false}
          rows={activity.map((segment) => ({
            key: segment.segment,
            title: segment.segment,
            detail: `${customers(segment.customerCount)} · ${days(segment.daysSinceLastPurchase)} desde la última compra (promedio)`,
            value: price.format(segment.averageSpent),
            note: `${percent(segment.percentage)} del total`,
          }))}
        />
      </Section>
      <Cohorts cohorts={cohorts} />
    </>
  );
}

export const customerRetention = defineReport<RetentionData>({
  slug: 'customer-retention',
  title: 'Retención de clientes',
  description: 'Análisis de retención, tasa de abandono y comportamiento de clientes en el tiempo',
  period: { lastMonths: 12 },
  read: async (query) => {
    const { storeId } = query;
    const [retention, activity, cohorts] = await Promise.all([
      unwrap(api.GET('/api/v1/reports/customers/retention', { params: { query } })),
      unwrap(api.GET('/api/v1/reports/customers/activity', { params: { query } })),
      unwrap(api.GET('/api/v1/reports/customers/cohorts', { params: { query: storeId ? { storeId } : {} } })),
    ]);
    return { retention, activity: activity.data, cohorts: cohorts.data };
  },
  excel: (query, signal) =>
    api.GET('/api/v1/reports/customers/retention/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ activity }) => activity.every((segment) => segment.customerCount === 0),
  Content,
});
