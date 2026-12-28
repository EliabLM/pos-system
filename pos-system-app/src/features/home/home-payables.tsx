import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { countText } from '@/features/accounts-payable/figures';
import type { usePayablesSummary } from '@/features/accounts-payable/use-accounts-payable';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { radius, useColors } from '@/ui/theme';
import { CardFailure } from './card-failure';

const installmentsText = (count: number): string =>
  count === 0 ? 'Ninguna cuota' : count === 1 ? '1 cuota' : `${count} cuotas`;

export function HomePayables({ query, announced }: { query: ReturnType<typeof usePayablesSummary>; announced: boolean }) {
  const colors = useColors();
  const data = query.data;

  if (query.error && !data) return <CardFailure query={query} announced={announced} />;
  if (!data || (data.overdue === 0 && data.upcoming.amount === 0)) return null;

  const late = data.overdue > 0;
  const overdue = purchaseMoney(data.overdue);
  const upcoming = purchaseMoney(data.upcoming.amount);
  const upcomingHint = late ? installmentsText(data.upcoming.count) : 'Nada vencido';
  const label = [
    'Cuentas por pagar.',
    late ? `Vencido ${overdue}, ${countText(data.overdueSuppliers)}.` : null,
    `Próximos 7 días ${upcoming}, ${upcomingHint.toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push('/accounts-payable')}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <View style={styles.title}>
          <SymbolView name={{ ios: 'wallet.pass', android: 'account_balance_wallet' }} tintColor={colors.successText} size={20} />
          <Text style={[styles.titleText, { color: colors.text }]}>Cuentas por pagar</Text>
        </View>
        <Text style={[styles.chevron, { color: colors.textMuted }]}>
          ›
        </Text>
      </View>
      <View style={styles.pair}>
        {late && (
          <Figure
            label="Vencido"
            value={overdue}
            hint={countText(data.overdueSuppliers)}
            background={colors.destructiveWash}
            accent={colors.down}
            caption={colors.down}
            muted={colors.textMuted}
          />
        )}
        <Figure label="Próximos 7 días" value={upcoming} hint={upcomingHint} background={colors.track} accent={colors.text} caption={colors.textMuted} muted={colors.textMuted} />
      </View>
      <Text style={[styles.note, { color: colors.textMuted }]}>Lo que debes a proveedores. No depende de la tienda.</Text>
    </Pressable>
  );
}

export function Figure({
  label,
  value,
  hint,
  background,
  accent,
  caption,
  muted,
}: {
  label: string;
  value: string;
  hint?: string;
  background: string;
  accent: string;
  caption: string;
  muted: string;
}) {
  return (
    <View style={[styles.figure, { backgroundColor: background }]}>
      <Text style={[styles.caption, { color: caption }]}>{label}</Text>
      <Text style={[styles.value, { color: accent }]}>{value}</Text>
      {hint !== undefined && <Text style={[styles.caption, { color: muted }]}>{hint}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 4 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  titleText: { fontSize: 16, fontWeight: '600' },
  chevron: { fontSize: 22 },
  pair: { flexDirection: 'row', gap: 8 },
  figure: { flex: 1, borderRadius: radius.control, padding: 12, gap: 2 },
  caption: { fontSize: 13 },
  value: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { fontSize: 13, paddingHorizontal: 4 },
});
