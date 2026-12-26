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
import { expensesLink, outgoing } from './shared';

const CASH_FLOW_STORE_NOTE = 'No incluye los gastos generales del negocio, los pagos a proveedores ni los préstamos';
const NOT_COUNTED =
  'Las compras, los retiros de caja, las devoluciones y las rebajas de proveedores no cuentan como salidas.';

const shareOf = (amount: number, total: number) => (amount / (total || 1)) * 100;

function Content({ data: { summary, data }, query }: { data: CashFlowReport; query: ReportQuery }) {
  const colors = useColors();
  const { cashByMethod, outflowsByMethod } = summary;
  return (
    <>
      <Stats>
        <Stat wide label="Entradas" value={price.format(summary.cashInflows)} />
        <Stat label="Gastos" value={price.format(summary.expenseOutflows)} tone="negative" />
        <Stat label="Pagos a proveedores" value={price.format(summary.supplierPaymentOutflows)} tone="negative" />
        {summary.loanPaymentOutflows > 0 && (
          <Stat label="Pagos de préstamos" value={price.format(summary.loanPaymentOutflows)} tone="negative" />
        )}
        <Stat wide label="Neto" value={price.format(summary.netCashFlow)} tone={toneOfProfit(summary.netCashFlow)} />
      </Stats>
      <Section title="Tendencia de entradas y salidas" description="Evolución de entradas, salidas y neto en el período">
        <LineChart
          labels={data.map((row) => periodLabel(row.period, query))}
          series={[
            { name: 'Entradas', color: 'green', values: data.map((row) => row.inflows) },
            { name: 'Salidas', color: 'red', values: data.map((row) => row.outflows) },
            { name: 'Neto', color: 'blue', filled: false, values: data.map((row) => row.net) },
          ]}
          formatValue={price.format}
          accessibilityLabel="Gráfica de la tendencia de entradas y salidas"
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
        description={
          query.storeId
            ? `Gastos de esta tienda. ${CASH_FLOW_STORE_NOTE}`
            : 'Gastos, pagos a proveedores y pagos de préstamos de todo el negocio'
        }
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
            <Text style={[styles.none, { color: colors.textMuted }]}>No registraste gastos, pagos a proveedores ni pagos de préstamos en este período.</Text>
          </View>
        )}
        <Link {...expensesLink(query)} />
      </Section>
      <Section title="Resumen de entradas y salidas" description="Cálculo del neto de dinero">
        <Ledger
          rows={[
            { key: 'in', label: 'Entradas', value: price.format(summary.cashInflows) },
            ...(summary.loanInflows > 0
              ? [{ key: 'loans-in', label: 'Préstamos recibidos (ya están en las entradas)', value: price.format(summary.loanInflows), indent: true }]
              : []),
            { key: 'expenses', label: 'Gastos', value: outgoing(summary.expenseOutflows), tone: 'negative' },
            {
              key: 'suppliers',
              label: 'Pagos a proveedores',
              value: outgoing(summary.supplierPaymentOutflows),
              tone: 'negative',
            },
            ...(summary.loanPaymentOutflows > 0
              ? [
                  {
                    key: 'loan-payments',
                    label: 'Pagos de préstamos',
                    value: outgoing(summary.loanPaymentOutflows),
                    tone: 'negative' as const,
                  },
                ]
              : []),
            { key: 'out', label: 'Salidas', value: outgoing(summary.cashOutflows), tone: 'negative' },
            {
              key: 'net',
              label: 'Neto',
              value: price.format(summary.netCashFlow),
              tone: toneOfProfit(summary.netCashFlow),
              strong: true,
            },
          ]}
        />
      </Section>
      <Footnote text={query.storeId ? `${NOT_COUNTED} ${CASH_FLOW_STORE_NOTE}.` : NOT_COUNTED} />
    </>
  );
}

export const cashFlow = defineReport<CashFlowReport>({
  slug: 'cash-flow',
  title: 'Entradas y salidas de dinero',
  description:
    'Lo que cobraste, los préstamos que recibiste, los gastos, los pagos a proveedores y los pagos de préstamos, por medio de pago, con el neto',
  read: (query) => unwrap(api.GET('/api/v1/reports/financial/cash-flow', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/financial/cash-flow/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});

const styles = StyleSheet.create({
  none: { fontSize: 14 },
});
