import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useCustomerAccount } from '@/features/accounts-receivable/use-accounts-receivable';
import { Pill } from '@/features/accounts-payable/payables-ui';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { useColors } from '@/ui/theme';
import { DetailCard } from './detail-card';
import { ReadFailure } from './read-failure';

export function CustomerReceivableSection({ customerId }: { customerId: string }) {
  const colors = useColors();
  const account = useCustomerAccount(customerId);

  if (!account.data) {
    return (
      <DetailCard>
        {account.isPending ? <ActivityIndicator accessibilityLabel="Cargando el saldo por cobrar" color={colors.primary} /> : <ReadFailure read={account} />}
      </DetailCard>
    );
  }
  const { balance, overdue } = account.data.summary;
  const amount = purchaseMoney(balance);

  return (
    <DetailCard>
      {account.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          No se pudo actualizar el saldo. Lo que ves puede estar desactualizado.
        </Text>
      )}
      <View accessible accessibilityLabel={`Saldo por cobrar: ${amount}`} style={styles.figure}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>Saldo por cobrar</Text>
        <Text style={[styles.big, { color: colors.text }]}>{amount}</Text>
      </View>
      <View style={styles.line}>
        <View style={styles.pill}>{overdue > 0 && <Pill label={`Vencido ${purchaseMoney(overdue)}`} tone="danger" />}</View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ver cuenta"
          onPress={() => router.push({ pathname: '/accounts-receivable/[target]', params: { target: customerId } })}
          style={styles.link}>
          <Text style={[styles.linkText, { color: colors.primary }]}>Ver cuenta ›</Text>
        </Pressable>
      </View>
    </DetailCard>
  );
}

const styles = StyleSheet.create({
  figure: { gap: 2 },
  caption: { fontSize: 13 },
  big: { fontSize: 28, fontWeight: '700' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  pill: { flexShrink: 1 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '500' },
});
