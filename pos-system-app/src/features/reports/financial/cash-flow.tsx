import { unwrap } from '@pos/api-client';
import type { CashFlowReport } from '@pos/dto-types';
import { StyleSheet, Text, View } from 'react-native';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { LineChart } from '@/ui/charts';
import { useColors } from '@/ui/theme';
import { Bars, Footnote, Ledger, Link, Section, Stat, Stats, toneOfProfit } from '../blocks';
import { percent } from '../format';
import type { ReportQuery } from '../report-definition';
import { periodLabel } from '../report-range';
import { defineReport } from '../report-screen';
import { COLORS } from '../sales/distribution';
import { expensesLink, outgoing, STORE_NOTE } from './shared';

const NOT_COUNTED = 'Las compras, los retiros de caja y las devoluciones no cuentan como salidas.';

const shareOf = (amount: number, total: number) => (amount / (total || 1)) * 100;

function Content({ data: { summary, data }, query }: { data: CashFlowReport; query: ReportQuery }) {
  const colors = useColors();
  const { cashByMethod, outflowsByMethod } = summary;
  return (
    <>
      <Stats>
        <Stat wide label="Entradas de efectivo" value={price.format(summary.cashInflows)} />
        <Stat label="Salidas (gastos)" value={price.format(summary.cashOutflows)} tone="negative" />
        <Stat label="Flujo neto" value={price.format(summary.netCashFlow)} tone={toneOfProfit(summary.netCashFlow)} />
      </Stats>
      <Section title="Tendencia de flujo de caja" description="Evolución de entradas, salidas y flujo neto en el período">
        <LineChart
          labels={data.map((row) => periodLabel(row.period, query))}
          series={[
            { name: 'Entradas', color: 'green', values: data.map((row) => row.inflows) },
            { name: 'Salidas', color: 'red', values: data.map((row) => row.outflows) },
            { name: 'Flujo neto', color: 'blue', filled: false, values: data.map((row) => row.net) },
          ]}
          formatValue={price.format}
          accessibilityLabel="Gráfica de la tendencia de flujo de caja"
        />
      </Section>
      {cashByMethod.length > 0 && (
        <Section title="Distribución por método de pago" description="Porcentaje de efectivo recibido por cada método">
          <Bars
            rows={cashByMethod.map((method, index) => {
              const share = shareOf(method.amount, summary.cashInflows);
              return {
                key: method.method,
                label: method.method,
                size: share,
                value: percent(share),
                note: price.format(method.amount),
                color: COLORS[index % COLORS.length],
              };
            })}
          />
        </Section>
      )}
      <Section
        title="Salidas por medio de pago"
        description={query.storeId ? `Gastos de esta tienda. ${STORE_NOTE}` : 'Gastos de todo el negocio'}
        aside={price.format(summary.cashOutflows)}>
        {outflowsByMethod.length > 0 ? (
          <Ledger
            rows={outflowsByMethod.map((method) => ({
              key: method.method,
              label: method.method,
              value: price.format(method.amount),
              note: percent(shareOf(method.amount, summary.cashOutflows)),
            }))}
          />
        ) : (
          <View>
            <Text style={[styles.none, { color: colors.textMuted }]}>No registraste gastos en este período.</Text>
          </View>
        )}
        <Link {...expensesLink(query)} />
      </Section>
      <Section title="Resumen de flujo de caja" description="Cálculo del flujo neto de efectivo">
        <Ledger
          rows={[
            { key: 'in', label: 'Entradas de efectivo', value: price.format(summary.cashInflows) },
            { key: 'out', label: 'Salidas (gastos)', value: outgoing(summary.cashOutflows), tone: 'negative' },
            {
              key: 'net',
              label: 'Flujo neto de efectivo',
              value: price.format(summary.netCashFlow),
              tone: toneOfProfit(summary.netCashFlow),
              strong: true,
            },
          ]}
        />
      </Section>
      <Footnote text={query.storeId ? `${NOT_COUNTED} ${STORE_NOTE}.` : NOT_COUNTED} />
    </>
  );
}

export const cashFlow = defineReport<CashFlowReport>({
  slug: 'cash-flow',
  title: 'Flujo de caja',
  description: 'Lo que cobraste y los gastos que pagaste, por medio de pago, con el flujo neto',
  read: (query) => unwrap(api.GET('/api/v1/reports/financial/cash-flow', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/financial/cash-flow/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});

const styles = StyleSheet.create({
  none: { fontSize: 14 },
});
