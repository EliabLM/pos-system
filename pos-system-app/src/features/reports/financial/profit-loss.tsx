import { unwrap } from '@pos/api-client';
import type { ProfitLossReport } from '@pos/dto-types';
import { router } from 'expo-router';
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
import { lostBalancesView } from './lost-balances';
import { expensesLink, outgoing, STORE_NOTE } from './shared';

function Content({ data: { summary, data }, query }: { data: ProfitLossReport; query: ReportQuery }) {
  const colors = useColors();
  const categories = summary.expensesByCategory;
  const link = expensesLink(query);
  const lost = lostBalancesView(summary);
  return (
    <>
      <Stats>
        <Stat label="Ingresos totales" value={price.format(summary.totalRevenue)} />
        <Stat label="Ganancia bruta" value={price.format(summary.grossProfit)} />
        <Stat label="Margen bruto" value={percent(summary.grossMargin)} />
        <Stat
          label="Ganancia neta"
          value={price.format(summary.netProfit)}
          note="Ya descuenta gastos y saldos perdidos"
          tone={toneOfProfit(summary.netProfit)}
        />
        <Stat label="Saldos perdidos" value={lost.amount} note="Dados por perdidos menos recuperados" tone={lost.tone} />
      </Stats>
      <Section
        title="Tendencia de P&G"
        description="Evolución de ingresos, costos, gastos de operación y ganancias en el período">
        <LineChart
          labels={data.map((row) => periodLabel(row.period, query))}
          series={[
            { name: 'Ingresos', color: 'blue', values: data.map((row) => row.revenue) },
            { name: 'Costo', color: 'red', filled: false, values: data.map((row) => row.cogs) },
            { name: 'Ganancia bruta', color: 'green', filled: false, values: data.map((row) => row.grossProfit) },
            {
              name: 'Gastos de operación',
              color: 'orange',
              filled: false,
              dashed: true,
              values: data.map((row) => row.operatingExpenses),
            },
            ...(summary.loanInterest > 0
              ? [
                  {
                    name: 'Intereses y otros cobros',
                    color: 'purple' as const,
                    filled: false,
                    dashed: true,
                    values: data.map((row) => row.loanInterest),
                  },
                ]
              : []),
            { name: 'Ganancia neta', color: 'ink', filled: false, values: data.map((row) => row.netProfit) },
          ]}
          formatValue={price.format}
          accessibilityLabel="Gráfica de la tendencia de pérdidas y ganancias"
        />
      </Section>
      <Stats>
        <Stat wide label="Costo de ventas" value={price.format(summary.costOfGoodsSold)} note="Egresos del período" />
        <Stat label="Margen neto" value={percent(summary.netMargin)} note="Ganancia neta / Ingresos" />
        <Stat
          label="Gastos de operación"
          value={price.format(summary.operatingExpenses)}
          note={query.storeId ? STORE_NOTE : undefined}
          link={link}
        />
      </Stats>
      <Section
        title="Desglose del estado de resultados"
        description="Flujo de cálculo desde ingresos hasta ganancia neta">
        <Ledger
          rows={[
            { key: 'revenue', label: 'Ingresos totales', value: price.format(summary.totalRevenue) },
            { key: 'cogs', label: '(-) Costo de ventas', value: outgoing(summary.costOfGoodsSold), tone: 'negative' },
            { key: 'gross', label: 'Ganancia bruta', value: price.format(summary.grossProfit), strong: true },
            {
              key: 'expenses',
              label: '(-) Gastos de operación',
              value: outgoing(summary.operatingExpenses),
              tone: 'negative',
            },
            ...categories.map((category) => ({
              key: category.categoryId,
              label: category.categoryName,
              value: price.format(category.amount),
              indent: true,
            })),
            ...(summary.loanInterest > 0
              ? [
                  {
                    key: 'loan-interest',
                    label: '(-) Intereses y otros cobros',
                    value: outgoing(summary.loanInterest),
                    tone: 'negative' as const,
                  },
                ]
              : []),
            { key: 'lost', label: lost.label, value: lost.amount, tone: lost.tone },
            ...(lost.detailed
              ? [
                  { key: 'written-off', label: 'Dados por perdidos', value: lost.writtenOff, indent: true },
                  { key: 'recovered', label: 'Recuperados', value: lost.recovered, tone: lost.recoveredTone, indent: true },
                ]
              : []),
            {
              key: 'net',
              label: 'Ganancia neta',
              value: price.format(summary.netProfit),
              tone: toneOfProfit(summary.netProfit),
              strong: true,
            },
          ]}
        />
        <Footnote text={lost.note} />
        <Link
          label="Ver saldos perdidos"
          onPress={() => router.push({ pathname: '/accounts-receivable', params: { filtro: 'perdidos', ...(query.storeId ? { storeId: query.storeId } : {}) } })}
        />
        {summary.loanInterest > 0 && (
          <Footnote text="Solo restan los intereses y otros cobros de tus préstamos. Recibir un préstamo no sube la ganancia y devolver el capital no la baja." />
        )}
      </Section>
      <Section
        title="Gastos de operación por categoría"
        description={
          query.storeId ? `En qué se fue la plata de esta tienda. ${STORE_NOTE}` : 'En qué se fue la plata del negocio'
        }>
        {categories.length > 0 ? (
          <Bars
            rows={categories.map((category) => ({
              key: category.categoryId,
              label: category.categoryName,
              size: category.amount,
              value: price.format(category.amount),
              color: 'red',
            }))}
          />
        ) : (
          <View style={styles.none}>
            <Text style={[styles.noneText, { color: colors.textMuted }]}>No registraste gastos en este período.</Text>
            <Link {...link} />
          </View>
        )}
      </Section>
    </>
  );
}

export const profitLoss = defineReport<ProfitLossReport>({
  slug: 'profit-loss',
  title: 'Estado de resultados',
  description: 'Análisis de ingresos, costos, ganancia bruta y neta',
  read: (query) => unwrap(api.GET('/api/v1/reports/financial/profit-loss', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/financial/profit-loss/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});

const styles = StyleSheet.create({
  none: { gap: 8 },
  noneText: { fontSize: 14 },
});
