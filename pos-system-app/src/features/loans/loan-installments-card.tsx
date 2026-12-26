import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { radius, useColors } from '@/ui/theme';
import { Button } from '@/ui/button';
import { loanMoney } from './loan-draft';
import {
  interestOnlyWindow,
  overdueAgo,
  planDescription,
  visibleInstallments,
  type Installment,
  type Plan,
} from './loan-installments';
import { stamp } from './loan-plan-draft';

interface RowProps {
  installment: Installment;
  today: string;
  interestOnly: boolean;
  isLast: boolean;
}

const statusText = (installment: Installment, today: string) =>
  installment.status === 'PAID'
    ? 'Pagada'
    : installment.status === 'OVERDUE'
      ? 'Vencida'
      : installment.dueDate === today
        ? 'Hoy'
        : 'Por venir';

function Badge({ installment, today }: { installment: Installment; today: string }) {
  const colors = useColors();
  const [text, background, color] =
    installment.status === 'PAID'
      ? ['Pagada', colors.success, colors.successText]
      : installment.status === 'OVERDUE'
        ? ['Vencida', colors.destructiveSoft, colors.destructive]
        : installment.dueDate === today
          ? ['Hoy', colors.gold, colors.goldText]
          : ['Por venir', colors.track, colors.textMuted];
  return <Text style={[styles.badge, { backgroundColor: background, color }]}>{text}</Text>;
}

export function InstallmentRow({ installment, today, interestOnly, isLast }: RowProps) {
  const colors = useColors();
  const overdue = installment.status === 'OVERDUE';
  const partial = installment.pending > 0 && installment.pending < installment.amount;
  const dot =
    installment.status === 'PAID'
      ? { backgroundColor: colors.primary, borderColor: colors.primary }
      : overdue
        ? { backgroundColor: colors.destructive, borderColor: colors.destructive }
        : { backgroundColor: 'transparent', borderColor: installment.dueDate === today ? colors.primary : colors.textMuted };
  const sub = overdue
    ? overdueAgo(installment.dueDate, today)
    : isLast && interestOnly
      ? 'Última: capital completo + intereses'
      : interestOnly && installment.capital === 0
        ? 'Solo intereses'
        : partial
          ? `Falta de ${loanMoney.format(installment.amount)}`
          : null;
  const label = `${stamp(installment.dueDate, today)}, ${loanMoney.format(partial ? installment.pending : installment.amount)}, ${statusText(installment, today)}`;
  return (
    <View accessible accessibilityLabel={label} style={[styles.row, { borderTopColor: colors.border }]}>
      <View style={[styles.mark, dot]} />
      <View style={styles.date}>
        <Text style={[styles.main, { color: colors.text }]}>{stamp(installment.dueDate, today)}</Text>
        {sub && <Text style={[styles.sub, { color: colors.textMuted }]}>{sub}</Text>}
      </View>
      <Text style={[styles.amount, { color: overdue ? colors.destructive : colors.text }]}>
        {loanMoney.format(partial ? installment.pending : installment.amount)}
      </Text>
      <Badge installment={installment} today={today} />
    </View>
  );
}

function AllInstallments({
  plan,
  installments,
  today,
  onClose,
}: {
  plan: Plan;
  installments: Installment[];
  today: string;
  onClose: () => void;
}) {
  const colors = useColors();
  const interestOnly = plan.kind === 'INTEREST_ONLY';
  const lastNumber = installments[installments.length - 1]?.number;
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.card }]}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {`Las ${installments.length} cuotas`}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" hitSlop={8} onPress={onClose} style={styles.close}>
            <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} tintColor={colors.textMuted} size={18} />
          </Pressable>
        </View>
        <FlatList
          data={installments}
          keyExtractor={(item) => String(item.number)}
          initialNumToRender={20}
          maxToRenderPerBatch={30}
          windowSize={9}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <InstallmentRow installment={item} today={today} interestOnly={interestOnly} isLast={interestOnly && item.number === lastNumber} />
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}

interface Props {
  plan: Plan | null;
  installments: Installment[];
  open: boolean;
  today: string;
  onEdit: () => void;
}

export function LoanInstallmentsCard({ plan, installments, open, today, onEdit }: Props) {
  const colors = useColors();
  const [all, setAll] = useState(false);
  const box = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];

  if (!plan) {
    return (
      <View style={box}>
        <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
          Cuotas
        </Text>
        <Text style={{ color: colors.textMuted }}>Sin plan de cuotas: pagas cuando puedas y nunca sale vencido.</Text>
        {open && <Button title="Definir plan" variant="outline" onPress={onEdit} />}
      </View>
    );
  }

  const interestOnly = plan.kind === 'INTEREST_ONLY';
  const window = interestOnly ? interestOnlyWindow(installments) : null;
  const rows = window ? window.rows : visibleInstallments(installments);
  const lastNumber = installments[installments.length - 1]?.number;
  const hidden = installments.length > rows.length;

  return (
    <View style={box}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
          Cuotas
        </Text>
        {hidden && (
          <Pressable accessibilityRole="button" accessibilityLabel={`Ver las ${installments.length} cuotas`} hitSlop={8} onPress={() => setAll(true)}>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>{`Ver las ${installments.length}`}</Text>
          </Pressable>
        )}
      </View>
      <Text style={[styles.sub, { color: colors.textMuted }]}>{planDescription(plan, today)}</Text>
      {installments.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>El préstamo quedó pagado antes de la primera cuota.</Text>
      ) : (
        rows.map((installment, position) => (
          <View key={installment.number}>
            {window && window.hiddenBeforeLast > 0 && position === rows.length - 1 && (
              <Text style={[styles.gap, { color: colors.textMuted }]}>
                {`… ${window.hiddenBeforeLast} ${window.hiddenBeforeLast === 1 ? 'cuota más' : 'cuotas más'}`}
              </Text>
            )}
            <InstallmentRow
              installment={installment}
              today={today}
              interestOnly={interestOnly}
              isLast={interestOnly && installment.number === lastNumber && open}
            />
          </View>
        ))
      )}
      {open && <Button title="Corregir plan" variant="outline" onPress={onEdit} />}
      {all && <AllInstallments plan={plan} installments={installments} today={today} onClose={() => setAll(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  section: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1 },
  mark: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  date: { flex: 1, gap: 1 },
  main: { fontSize: 15, fontWeight: '500' },
  amount: { fontSize: 15, fontWeight: '700' },
  badge: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden', minWidth: 64, textAlign: 'center' },
  gap: { fontSize: 13, paddingVertical: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  title: { fontSize: 20, fontWeight: '600' },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, paddingBottom: 24, width: '100%', maxWidth: 480, alignSelf: 'center' },
});
