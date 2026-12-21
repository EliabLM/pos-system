import { StyleSheet, Text, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';

const percent = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const unitProfit = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function MarginSummary({ cost, sale }: { cost: number; sale: number }) {
  const colors = useColors();
  const profit = Math.round((sale - cost) * 100) / 100;
  const margin = (profit / cost) * 100;
  const low = profit > 0 && Number(margin.toFixed(2)) < 20;
  const tint = profit < 0 ? colors.destructive : colors.text;
  const figure = (label: string, value: string) => (
    <View style={styles.figure}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.value, { color: tint }]}>{value}</Text>
    </View>
  );

  return (
    <>
      <View style={[styles.box, { borderColor: colors.border }]}>
        {figure('Margen de ganancia', `${percent.format(margin)} %`)}
        {figure('Ganancia por unidad', unitProfit.format(profit))}
      </View>
      {low && (
        <Text style={[styles.warning, { backgroundColor: colors.warning, color: colors.warningText }]}>
          El margen de ganancia es bajo (menos del 20%). Considera ajustar el precio de venta.
        </Text>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: 16, borderWidth: 1, borderRadius: radius.control, padding: 12 },
  figure: { flex: 1, gap: 2 },
  label: { fontSize: 13 },
  value: { fontSize: 14, fontWeight: '600' },
  warning: { fontSize: 13, borderRadius: radius.control, padding: 12, overflow: 'hidden' },
});
