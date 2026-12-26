import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { loanMoney } from '@/features/loans/loan-draft';
import type { useLoansSummary } from '@/features/loans/use-loans';
import { radius, useColors } from '@/ui/theme';
import { CardFailure } from './card-failure';
import { Figure } from './home-payables';
import { overdueHint, todayHint, upcomingLine } from './home-loans-text';

export function HomeLoans({ query, announced }: { query: ReturnType<typeof useLoansSummary>; announced: boolean }) {
  const colors = useColors();
  const data = query.data;

  if (query.error && !data) return <CardFailure query={query} announced={announced} />;
  if (!data || data.withPlan === 0) return null;

  const late = data.overdue.amount > 0;
  const overdue = loanMoney.format(data.overdue.amount);
  const today = loanMoney.format(data.today.amount);
  const upcoming = loanMoney.format(data.upcoming.amount);
  const overdueNote = overdueHint(data.overdue.count);
  const todayNote = todayHint(data);
  const upcomingNote = upcomingLine(data.upcoming);
  const label = [
    'Préstamos.',
    `Vencido ${overdue}, ${overdueNote.toLowerCase()}.`,
    `Cuota de hoy ${today}, ${todayNote === 'Ninguna cuota' ? 'ninguna cuota' : todayNote}.`,
    `Próximos 7 días ${upcoming}, ${upcomingNote}`,
  ].join(' ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push('/loans')}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <View style={styles.title}>
          <SymbolView name={{ ios: 'building.columns', android: 'account_balance' }} tintColor={colors.successText} size={20} />
          <Text style={[styles.titleText, { color: colors.text }]}>Préstamos</Text>
        </View>
        <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
      </View>
      <View style={styles.pair}>
        <Figure
          label="Vencido"
          value={overdue}
          hint={overdueNote}
          background={late ? colors.destructiveWash : colors.track}
          accent={late ? colors.down : colors.text}
          caption={late ? colors.down : colors.textMuted}
          muted={colors.textMuted}
        />
        <Figure label="Cuota de hoy" value={today} hint={todayNote} background={colors.track} accent={colors.text} caption={colors.textMuted} muted={colors.textMuted} />
      </View>
      <Text style={[styles.note, { color: colors.textMuted }]}>
        Próximos 7 días: <Text style={[styles.amount, { color: colors.text }]}>{upcoming}</Text>
        {` · ${upcomingNote}`}
      </Text>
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
  note: { fontSize: 13, paddingHorizontal: 4 },
  amount: { fontWeight: '700', fontVariant: ['tabular-nums'] },
});
