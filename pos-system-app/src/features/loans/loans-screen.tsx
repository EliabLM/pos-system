import type { Loan, LoansSummary } from '@pos/dto-types';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { Notice } from '@/features/expenses/notice';
import { useExcelExport } from '@/features/reports/use-excel-export';
import { api } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { loanMoney, loanSubtitle, nextInstallmentText, openCountText, overdueText, upcomingText } from './loan-draft';
import { useLoans } from './use-loans';

export function LoansScreen() {
  return (
    <OwnerOnly>
      <LoanList />
    </OwnerOnly>
  );
}

const excelSource = {
  slug: 'prestamos',
  excel: (_query: unknown, signal: AbortSignal) => api.GET('/api/v1/loans/export', { parseAs: 'arrayBuffer', signal }),
};

function LoanList() {
  const colors = useColors();
  const loans = useLoans();
  const excel = useExcelExport(excelSource, { from: '', to: '' });
  const data = loans.data;
  const open = data?.data.filter((loan) => loan.status === 'OPEN') ?? [];
  const paid = data?.data.filter((loan) => loan.status === 'PAID') ?? [];

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen
        options={{
          headerRight:
            data && data.data.length > 0
              ? () => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Compartir Excel"
                    accessibilityState={{ busy: excel.exporting, disabled: excel.exporting }}
                    disabled={excel.exporting}
                    hitSlop={8}
                    onPress={excel.start}
                    style={styles.share}>
                    {excel.exporting ? (
                      <ActivityIndicator size="small" color={colors.successText} />
                    ) : (
                      <SymbolView name={{ ios: 'square.and.arrow.up', android: 'ios_share' }} tintColor={colors.successText} size={20} />
                    )}
                  </Pressable>
                )
              : undefined,
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loans.isRefetching} onRefresh={() => void loans.refetch()} />}>
        {excel.failure && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {excel.failure}
          </Text>
        )}
        {loans.isPending ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : !data ? (
          <View style={styles.message}>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              No se pudieron cargar los préstamos. {loans.error ? failureOf(loans.error) : ''}
            </Text>
            <Button title="Reintentar" loading={loans.isFetching} onPress={() => void loans.refetch()} />
          </View>
        ) : data.data.length === 0 ? (
          <Empty />
        ) : (
          <>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={{ color: colors.textMuted }}>Capital que debes</Text>
              <Text style={[styles.total, { color: colors.text }]}>{loanMoney.format(data.summary.outstanding)}</Text>
              <Text style={[styles.small, { color: colors.textMuted }]}>{openCountText(data.summary.open)}</Text>
            </View>
            {data.summary.withPlan > 0 && <Due summary={data.summary} />}
            {open.length > 0 && <Group title="Lo que debes" loans={open} today={data.summary.upcoming.from} />}
            {open.length > 0 && (
              <Text style={[styles.small, { color: colors.textMuted }]}>
                {data.summary.withPlan > 0 ? 'Primero los que tienen algo vencido. ' : ''}El número es el capital que
                debes, sin intereses.
              </Text>
            )}
            {paid.length > 0 && <Group title="Pagados" loans={paid} today={data.summary.upcoming.from} />}
          </>
        )}
      </ScrollView>
      <Notice />
      <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
        <View style={styles.column}>
          <Button title="Registrar préstamo" onPress={() => router.push('/loans/new')} />
        </View>
      </View>
    </SafeAreaView>
  );
}

function Empty() {
  const colors = useColors();
  return (
    <View style={[styles.card, styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[styles.tile, { backgroundColor: colors.page }]}>
        <SymbolView
          name={{ ios: 'building.columns', android: 'account_balance', web: 'account_balance' }}
          tintColor={colors.text}
          size={24}
        />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>Todavía no tienes préstamos</Text>
      <Text style={[styles.centered, { color: colors.textMuted }]}>
        Anota la plata que te prestó un banco, un familiar o un prestamista. POS te dice cuánto debes, qué cuota toca
        y qué está vencido.
      </Text>
    </View>
  );
}

function Due({ summary }: { summary: LoansSummary }) {
  const colors = useColors();
  const late = summary.overdue.amount > 0;
  return (
    <View style={styles.pair}>
      <View
        style={[
          styles.card,
          styles.half,
          late
            ? { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }
            : { backgroundColor: colors.card, borderColor: colors.border },
        ]}>
        <Text style={{ color: late ? colors.down : colors.textMuted }}>Vencido</Text>
        <Text style={[styles.figure, { color: late ? colors.down : colors.text }]}>
          {loanMoney.format(summary.overdue.amount)}
        </Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>{overdueText(summary.overdue.count)}</Text>
      </View>
      <View style={[styles.card, styles.half, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ color: colors.textMuted }}>Próximos 7 días</Text>
        <Text style={[styles.figure, { color: colors.text }]}>{loanMoney.format(summary.upcoming.amount)}</Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>
          {upcomingText(summary.upcoming.count, summary.today.count)}
        </Text>
      </View>
    </View>
  );
}

function Group({ title, loans, today }: { title: string; loans: Loan[]; today: string }) {
  const colors = useColors();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.textMuted }]}>
        {title}
      </Text>
      <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {loans.map((loan, index) => (
          <LoanRow key={loan.id} loan={loan} first={index === 0} today={today} />
        ))}
      </View>
    </View>
  );
}

function LoanRow({ loan, first, today }: { loan: Loan; first: boolean; today: string }) {
  const colors = useColors();
  const paid = loan.status === 'PAID';
  const plan = loan.plan;
  const late = !paid && plan !== null && plan.overdue > 0;
  const subtitle = paid || !plan ? loanSubtitle(loan) : nextInstallmentText(plan.nextDue, today);
  const overdue = late && plan ? `Vencido ${loanMoney.format(plan.overdue)}` : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${loan.lender}, ${paid ? 'Pagado' : loanMoney.format(loan.outstanding)}, ${subtitle}${overdue ? `, ${overdue}` : ''}`}
      onPress={() => router.push({ pathname: '/loans/[id]', params: { id: loan.id } })}
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.lender, { color: colors.text }]}>{loan.lender}</Text>
        {!paid && <Text style={[styles.lender, { color: colors.text }]}>{loanMoney.format(loan.outstanding)}</Text>}
        {paid && (
          <Text style={[styles.chip, { backgroundColor: colors.success, color: colors.successText }]}>Pagado</Text>
        )}
      </View>
      <View style={styles.line}>
        <Text style={[styles.small, styles.shrink, { color: late ? colors.down : colors.textMuted }]}>{subtitle}</Text>
        {overdue && (
          <Text style={[styles.chip, { backgroundColor: colors.destructiveSoft, color: colors.down }]}>{overdue}</Text>
        )}
        {!paid && !plan && (
          <Text style={[styles.chip, { backgroundColor: colors.gold, color: colors.goldText }]}>Sin plan</Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  share: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 480, alignSelf: 'center', flexGrow: 1 },
  loading: { padding: 24 },
  message: { gap: 12, paddingVertical: 8 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 4 },
  total: { fontSize: 32, fontWeight: '700' },
  figure: { fontSize: 22, fontWeight: '700' },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  small: { fontSize: 13 },
  group: { gap: 8 },
  heading: { fontSize: 13, fontWeight: '600' },
  list: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
  row: { padding: 14, gap: 4 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  lender: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  shrink: { flexShrink: 1 },
  chip: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  empty: { alignItems: 'center', padding: 24, gap: 12 },
  tile: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  centered: { textAlign: 'center' },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
});
