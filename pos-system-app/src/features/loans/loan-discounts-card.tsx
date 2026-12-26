import type { LoanDiscount } from '@pos/dto-types';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { shortDay } from '@/features/expenses/format';
import { radius, useColors } from '@/ui/theme';
import { loanMoney } from './loan-draft';

export function LoanDiscountsCard({ discounts, onDelete }: { discounts: LoanDiscount[]; onDelete: (discount: LoanDiscount) => void }) {
  const colors = useColors();
  if (discounts.length === 0) return null;
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Rebajas
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>No son pagos ni ganancia</Text>
      </View>
      {discounts.map((discount) => (
        <View key={discount.id} style={[styles.row, { borderTopColor: colors.border }]}>
          <View style={styles.text}>
            <Text style={[styles.main, { color: colors.text }]}>{shortDay(discount.discountDate)}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>{discount.reason}</Text>
          </View>
          <Text style={[styles.amount, { color: colors.text }]}>{loanMoney.format(discount.amount)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Borrar la rebaja del ${shortDay(discount.discountDate)}`}
            hitSlop={8}
            onPress={() => onDelete(discount)}
            style={styles.mark}>
            <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={colors.destructive} size={18} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: 1 },
  text: { flex: 1, gap: 2 },
  main: { fontSize: 15, fontWeight: '500' },
  amount: { fontSize: 15, fontWeight: '700' },
  mark: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
});
