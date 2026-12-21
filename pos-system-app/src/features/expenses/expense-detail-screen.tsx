import type { Expense } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { DeleteExpense } from './delete-expense';
import { expenseMoney, shortDay, WHOLE_BUSINESS } from './format';
import { Notice } from './notice';
import { useExpense } from './use-expenses';

export function ExpenseDetailScreen() {
  return (
    <OwnerOnly>
      <FoundExpense />
    </OwnerOnly>
  );
}

function FoundExpense() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const expense = useExpense(id);
  return expense ? <ExpenseDetail expense={expense} /> : <MissingExpense />;
}

export function MissingExpense() {
  const colors = useColors();
  return (
    <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
      <Text style={{ color: colors.textMuted }}>No encontramos este gasto. Ábrelo desde la lista.</Text>
      <Button title="Ver gastos" variant="outline" onPress={() => router.dismissTo('/expenses')} />
    </View>
  );
}

function ExpenseDetail({ expense }: { expense: Expense }) {
  const colors = useColors();
  const [deleting, setDeleting] = useState(false);
  const box = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const rows = [
    ['Fecha', shortDay(expense.expenseDate)],
    ['Categoría', expense.category.name],
    ['Medio de pago', expense.paymentMethod.name],
    ['Tienda', expense.store?.name ?? WHOLE_BUSINESS],
    ['Nota', expense.notes ?? '—'],
  ];

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={box}>
          <Text style={{ color: colors.textMuted }}>{expense.category.name}</Text>
          <Text style={[styles.amount, { color: colors.text }]}>{expenseMoney.format(expense.amount)}</Text>
          <Text style={{ color: colors.textMuted }}>No sale de la caja</Text>
        </View>
        <View style={box}>
          {rows.map(([label, value], index) => (
            <View
              key={label}
              style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
              <Text style={{ color: colors.textMuted }}>{label}</Text>
              <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
            </View>
          ))}
        </View>
        <Button
          title="Editar"
          variant="outline"
          onPress={() => router.push({ pathname: '/expenses/edit/[id]', params: { id: expense.id } })}
        />
        <Button title="Borrar gasto" variant="danger" onPress={() => setDeleting(true)} />
      </ScrollView>
      <Notice />
      {deleting && <DeleteExpense expense={expense} onClose={() => setDeleting(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 480, alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 4 },
  amount: { fontSize: 30, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 8 },
  value: { flexShrink: 1, textAlign: 'right' },
});
