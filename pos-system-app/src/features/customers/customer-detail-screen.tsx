import type { CustomerDetail } from '@pos/dto-types';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { useKnownRole } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { CustomerActions, InactiveBanner } from './customer-actions';
import { CustomerBalanceSection, CustomerPaymentsSection } from './customer-balance';
import { RecentPurchasesSection } from './customer-purchases';
import { CustomerStatisticsSection } from './customer-statistics';
import { documentTypeLabel, fullName, initials } from './format';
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
  const failure = customer.isError && (
    <>
      <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.destructive }]}>
        {failureOf(customer.error)}
      </Text>
      <Button title="Reintentar" loading={customer.isFetching} onPress={() => void customer.refetch()} />
    </>
  );
  if (!customer.data) {
    return <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>{failure}</View>;
  }
  return <Detail customer={customer.data} notice={failure} />;
}

function EditButton({ id }: { id: string }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Editar"
      onPress={() => router.push({ pathname: '/customers/edit/[id]', params: { id } })}
      style={styles.edit}>
      <Text style={[styles.editText, { color: colors.primary }]}>Editar</Text>
    </Pressable>
  );
}

function Detail({ customer, notice }: { customer: CustomerDetail; notice: ReactNode }) {
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ headerRight: owner ? () => <EditButton id={customer.id} /> : undefined }} />
      <ScrollView contentContainerStyle={styles.content}>
        {notice}
        <View style={styles.person}>
          <View style={[styles.avatar, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.initials, { color: colors.text }]}>{initials(customer)}</Text>
          </View>
          <View style={styles.who}>
            <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
              {fullName(customer)}
            </Text>
            {!customer.isActive && <Text style={[styles.inactive, { color: colors.textMuted }]}>Inactivo</Text>}
          </View>
        </View>
        {!customer.isActive && <InactiveBanner />}

        {owner && <CustomerStatisticsSection customerId={customer.id} />}
        <CustomerBalanceSection customerId={customer.id} />
        {owner && <RecentPurchasesSection customerId={customer.id} />}
        <CustomerPaymentsSection customerId={customer.id} />

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Field label="Tipo de documento" value={documentTypeLabel(customer.documentType) ?? EMPTY} />
          <Field label="Documento" value={customer.document ?? EMPTY} />
          <Field label="Teléfono" value={customer.phone ?? EMPTY} />
          <Field label="Correo" value={customer.email ?? EMPTY} />
          <Field label="Dirección" value={customer.address ?? EMPTY} />
          <Field label="Ciudad" value={[customer.city, customer.department].filter(Boolean).join(' · ') || EMPTY} />
        </View>

        {owner && <CustomerActions customer={customer} />}
      </ScrollView>
      <Notice />
    </View>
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
  person: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 56, height: 56, borderRadius: 28, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 18, fontWeight: '600' },
  who: { flex: 1, gap: 2 },
  name: { fontSize: 20, fontWeight: '600' },
  inactive: { fontSize: 13 },
  edit: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  editText: { fontSize: 16, fontWeight: '500' },
  card: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 12, paddingVertical: 4 },
  field: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 8 },
  label: { fontSize: 14 },
  value: { fontSize: 15, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
});
