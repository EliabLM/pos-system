import type { DashboardCashStatus } from '@pos/dto-types';
import { StyleSheet, Text, View } from 'react-native';

import { price } from '@/features/products/format';
import { radius, useColors, type Colors } from '@/ui/theme';
import { CardFailure } from './card-failure';
import type { useCashStatus } from './use-dashboard';

type Row = DashboardCashStatus['data'][number];

const percent = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const barColor = (type: Row['paymentType'], colors: Colors) =>
  ({ CASH: colors.primary, TRANSFER: colors.blue, CARD: colors.purple })[type as 'CASH' | 'TRANSFER' | 'CARD'] ?? colors.amber;

const count = (n: number) => (n === 1 ? '1 transacción' : `${n} transacciones`);

export function CashStatus({ query, announced }: { query: ReturnType<typeof useCashStatus>; announced: boolean }) {
  const colors = useColors();
  const rows = query.data;
  const total = rows?.reduce((sum, row) => sum + row.totalAmount, 0) ?? 0;
  const transactions = rows?.reduce((sum, row) => sum + row.transactionCount, 0) ?? 0;
  const mostUsed = rows?.reduce<Row | null>((best, row) => (!best || row.transactionCount > best.transactionCount ? row : best), null);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <View style={styles.headingText}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Cobros del día
          </Text>
          <Text style={[styles.description, { color: colors.textMuted }]}>Ingresos de hoy por método de pago</Text>
        </View>
        <View style={[styles.chip, { borderColor: colors.border }]}>
          <Text style={[styles.chipText, { color: colors.text }]}>Hoy</Text>
        </View>
      </View>
      <CardFailure query={query} announced={announced} />
      {rows === undefined && !query.error && <View accessibilityLabel="Cargando los cobros del día" style={[styles.loading, { backgroundColor: colors.border }]} />}
      {rows?.length === 0 && <Text style={[styles.empty, { color: colors.textMuted }]}>Aún no hay cobros hoy.</Text>}
      {rows !== undefined && rows.length > 0 && (
        <>
          <View style={[styles.total, { backgroundColor: colors.success, borderColor: colors.primary }]}>
            <Text style={[styles.totalLabel, { color: colors.textMuted }]}>Total del día</Text>
            <Text style={[styles.totalValue, { color: colors.successText }]}>{price.format(total)}</Text>
          </View>
          <Text style={[styles.section, { color: colors.textMuted }]}>DESGLOSE POR MÉTODO DE PAGO</Text>
          {rows.map((row) => (
            <View key={row.paymentMethodId} style={[styles.method, { borderColor: colors.border }]}>
              <View style={styles.line}>
                <Text style={[styles.methodName, { color: colors.text }]}>{row.paymentMethodName}</Text>
                <Text style={[styles.methodAmount, { color: colors.text }]}>{price.format(row.totalAmount)}</Text>
              </View>
              <View style={[styles.bar, { backgroundColor: colors.track }]}>
                <View style={{ width: `${Math.min(100, Math.max(0, row.percentageOfTotal))}%`, height: 8, borderRadius: 4, backgroundColor: barColor(row.paymentType, colors) }} />
              </View>
              <View style={styles.line}>
                <Text style={[styles.detail, { color: colors.textMuted }]}>{count(row.transactionCount)}</Text>
                <Text style={[styles.detail, { color: colors.textMuted }]}>{`${percent.format(row.percentageOfTotal)} %`}</Text>
              </View>
            </View>
          ))}
          <View style={styles.footer}>
            <Footer value={String(transactions)} label="Transacciones" />
            <Footer value={price.format(transactions > 0 ? total / transactions : 0)} label="Promedio" />
            <Footer value={mostUsed?.paymentMethodName ?? '—'} label="Más usado" />
          </View>
        </>
      )}
    </View>
  );
}

function Footer({ value, label }: { value: string; label: string }) {
  const colors = useColors();
  return (
    <View style={styles.footerItem}>
      <Text numberOfLines={1} style={[styles.footerValue, { color: colors.text }]}>
        {value}
      </Text>
      <Text style={[styles.detail, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  headingText: { flex: 1 },
  title: { fontSize: 18, fontWeight: '700' },
  description: { fontSize: 14, marginTop: 2 },
  chip: { borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 14, paddingVertical: 10 },
  chipText: { fontSize: 14 },
  loading: { height: 180, borderRadius: radius.control },
  empty: { fontSize: 14, paddingVertical: 24, textAlign: 'center' },
  total: { borderWidth: 1, borderRadius: radius.card, alignItems: 'center', padding: 14, gap: 2 },
  totalLabel: { fontSize: 14 },
  totalValue: { fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  section: { fontSize: 12, fontWeight: '700', letterSpacing: 0.6 },
  method: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  methodName: { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  methodAmount: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  detail: { fontSize: 14, fontVariant: ['tabular-nums'] },
  footer: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingTop: 4 },
  footerItem: { flex: 1, alignItems: 'center', gap: 2 },
  footerValue: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
