import type { LoanDetail } from '@pos/dto-types';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FormSheet } from '@/features/purchases/form-sheet';
import { radius, useColors } from '@/ui/theme';

export type MoreAction = 'prepayment' | 'payOff' | 'discount' | 'plan';

interface Item {
  action: MoreAction;
  title: string;
  hint: string;
  icon: SymbolViewProps['name'];
}

function Row({ item, first, onPick }: { item: Item; first: boolean; onPick: (action: MoreAction) => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.title}
      onPress={() => onPick(item.action)}
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <View style={[styles.icon, { backgroundColor: colors.track }]}>
        <SymbolView name={item.icon} tintColor={colors.text} size={18} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{item.hint}</Text>
      </View>
    </Pressable>
  );
}

export function LoanMoreSheet({ loan, onPick, onClose }: { loan: LoanDetail; onPick: (action: MoreAction) => void; onClose: () => void }) {
  const colors = useColors();
  const items: Item[] = [
    {
      action: 'prepayment',
      title: 'Abonar a capital',
      hint: 'Aparte de la cuota; luego anotas el plan que queda',
      icon: { ios: 'dollarsign.arrow.circlepath', android: 'paid', web: 'paid' },
    },
    {
      action: 'payOff',
      title: 'Pagar todo',
      hint: 'Capital que falta y lo que te cobran',
      icon: { ios: 'checkmark', android: 'check', web: 'check' },
    },
    {
      action: 'discount',
      title: 'Registrar rebaja',
      hint: 'Si te perdonan una parte',
      icon: { ios: 'minus', android: 'remove', web: 'remove' },
    },
    {
      action: 'plan',
      title: loan.plan ? 'Corregir plan' : 'Definir plan',
      hint: loan.plan ? 'Si lo anotaste mal; los pagos se quedan' : 'Cuotas con fechas; los pagos que hiciste cuentan',
      icon: { ios: 'calendar', android: 'calendar_today', web: 'calendar_today' },
    },
  ];
  return (
    <FormSheet title={loan.lender} onClose={onClose}>
      <View style={[styles.list, { borderColor: colors.border }]}>
        {items.map((item, index) => (
          <Row key={item.action} item={item} first={index === 0} onPick={onPick} />
        ))}
      </View>
      {!loan.canDelete && <Text style={{ color: colors.textMuted, fontSize: 13 }}>No se puede borrar: ya tiene pagos.</Text>}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  list: { borderWidth: 1, borderRadius: radius.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 56 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 1 },
  title: { fontSize: 16, fontWeight: '600' },
});
