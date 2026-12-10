import { ApiClientError } from '@pos/api-client';
import type { CustomerDetail } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { CustomerBalanceSection } from './customer-balance';
import { documentTypeLabel, fullName } from './format';
import { useCustomer } from './use-customer';

const EMPTY = '—';

export function CustomerDetailScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const customer = useCustomer(id);

  if (customer.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (customer.isError) {
    // An answer of the API says why; anything else is the connection.
    const failure = customer.error instanceof ApiClientError ? customer.error.message : OFFLINE_MESSAGE;
    return (
      <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
        <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.destructive }]}>
          {failure}
        </Text>
        <Button title="Reintentar" loading={customer.isFetching} onPress={() => void customer.refetch()} />
      </View>
    );
  }
  return <Detail customer={customer.data} />;
}

function Detail({ customer }: { customer: CustomerDetail }) {
  const colors = useColors();

  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
        {fullName(customer)}
      </Text>

      <CustomerBalanceSection customerId={customer.id} />

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Field label="Tipo de documento" value={documentTypeLabel(customer.documentType) ?? EMPTY} />
        <Field label="Documento" value={customer.document ?? EMPTY} />
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Field label="Teléfono" value={customer.phone ?? EMPTY} />
        <Field label="Correo" value={customer.email ?? EMPTY} />
        <Field label="Dirección" value={customer.address ?? EMPTY} />
        <Field label="Ciudad" value={customer.city ?? EMPTY} />
        <Field label="Departamento" value={customer.department ?? EMPTY} />
      </View>
    </ScrollView>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  messageText: { fontSize: 14 },
  content: { padding: 16, gap: 12 },
  name: { fontSize: 20, fontWeight: '600' },
  card: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 12, paddingVertical: 4 },
  field: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 8 },
  label: { fontSize: 14 },
  value: { fontSize: 15, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
});
