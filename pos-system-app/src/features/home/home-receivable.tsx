import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { useAccountsReceivable } from '@/features/accounts-receivable/use-accounts-receivable';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { Figure } from './home-payables';
import { overdueHint, RECEIVABLE_FAILURE, RECEIVABLE_NOTE } from './home-receivable-text';

export function HomeReceivable({ query, announced }: { query: ReturnType<typeof useAccountsReceivable>; announced: boolean }) {
  const colors = useColors();
  const data = query.data;

  if (query.error && !(announced && data)) return <Frame failure={query} />;
  if (!data || query.isPlaceholderData) return <Frame />;

  const { summary } = data;
  const late = summary.overdue > 0;
  const total = purchaseMoney(summary.total);
  const overdue = purchaseMoney(summary.overdue);
  const hint = overdueHint(summary);
  const label = ['Cuentas por cobrar.', `Total por cobrar ${total}.`, `Vencido ${overdue}, ${hint.toLowerCase()}`].join(' ');

  return (
    <Frame label={label}>
      <View style={styles.pair}>
        <Figure label="Total por cobrar" value={total} background={colors.track} accent={colors.text} caption={colors.textMuted} muted={colors.textMuted} />
        <Figure
          label="Vencido"
          value={overdue}
          hint={hint}
          background={late ? colors.destructiveWash : colors.track}
          accent={late ? colors.down : colors.text}
          caption={late ? colors.down : colors.textMuted}
          muted={colors.textMuted}
        />
      </View>
    </Frame>
  );
}

function Frame({ label, failure, children }: { label?: string; failure?: ReturnType<typeof useAccountsReceivable>; children?: React.ReactNode }) {
  const colors = useColors();
  const box = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const heading = (
    <View style={styles.heading}>
      <View style={styles.title}>
        <SymbolView name={{ ios: 'dollarsign.circle', android: 'paid' }} tintColor={colors.blue} size={20} />
        <Text style={[styles.titleText, { color: colors.text }]}>Cuentas por cobrar</Text>
      </View>
      <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
    </View>
  );
  const note = <Text style={[styles.note, { color: colors.textMuted }]}>{RECEIVABLE_NOTE}</Text>;

  if (failure) {
    return (
      <View style={box}>
        {heading}
        <Text accessibilityRole="alert" style={[styles.text, { color: colors.textMuted }]}>
          {RECEIVABLE_FAILURE}
        </Text>
        <View style={styles.retry}>
          <Button title="Reintentar" variant="outline" loading={failure.isFetching} onPress={() => void failure.refetch()} />
        </View>
        {note}
      </View>
    );
  }
  if (!label) {
    return (
      <View accessible accessibilityLabel="Cargando lo que te deben" accessibilityState={{ busy: true }} style={box}>
        {heading}
        <View style={styles.pair}>
          <View style={[styles.block, { backgroundColor: colors.border }]} />
          <View style={[styles.block, { backgroundColor: colors.border }]} />
        </View>
        {note}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push('/accounts-receivable')} style={box}>
      {heading}
      {children}
      {note}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 4 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  titleText: { fontSize: 16, fontWeight: '600' },
  chevron: { fontSize: 22 },
  pair: { flexDirection: 'row', gap: 8 },
  block: { flex: 1, height: 60, borderRadius: radius.control },
  text: { fontSize: 14, paddingHorizontal: 4 },
  retry: { alignSelf: 'flex-start' },
  note: { fontSize: 13, paddingHorizontal: 4 },
});
