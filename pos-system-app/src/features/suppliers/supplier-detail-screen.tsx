import type { Supplier, SupplierPurchase } from '@pos/dto-types';
import { router, Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { since } from '@/features/customers/customer-statistics';
import { DetailCard } from '@/features/customers/detail-card';
import { ReadFailure } from '@/features/customers/read-failure';
import { Notice } from '@/features/expenses/notice';
import { SupplierOpeningBalances } from '@/features/purchases/supplier-opening-balances';
import { money } from '@/features/shift/format';
import { type Colors, radius, useColors } from '@/ui/theme';
import { DeleteSupplier, ToggleSupplier } from './supplier-actions';
import { SupplierRoute } from './supplier-route';
import { useRecentSupplierPurchases, useSupplierStatistics } from './use-suppliers';

export function SupplierDetailScreen() {
  return <SupplierRoute>{(supplier, failure) => <Detail supplier={supplier} failure={failure} />}</SupplierRoute>;
}

const backToList = () => router.dismissTo('/settings/suppliers');

function Detail({ supplier, failure }: { supplier: Supplier; failure: ReactNode }) {
  const colors = useColors();
  const location = [supplier.address, supplier.city, supplier.department].filter(Boolean).join(', ');

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ headerRight: () => <EditLink id={supplier.id} /> }} />
      <ScrollView contentContainerStyle={styles.content}>
        {failure}
        <View style={styles.identity}>
          <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
            {supplier.name}
          </Text>
          <View style={styles.contact}>
            <Text style={[styles.contactName, { color: colors.textMuted }]}>
              {supplier.contactName ?? 'Sin contacto registrado'}
            </Text>
            <Text
              style={[
                styles.badge,
                supplier.isActive
                  ? { backgroundColor: colors.success, color: colors.successText }
                  : { backgroundColor: colors.track, color: colors.text },
              ]}>
              {supplier.isActive ? 'Activo' : 'Inactivo'}
            </Text>
          </View>
        </View>

        <Statistics supplierId={supplier.id} />
        <SupplierOpeningBalances supplier={{ id: supplier.id, name: supplier.name }} />
        <RecentPurchases supplierId={supplier.id} />

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Field label="NIT" value={supplier.taxId} />
          <Field label="Email" value={supplier.email} />
          <Field label="Teléfono" value={supplier.phone} />
          <Field label="Ubicación" value={location} />
          <Field label="Creado" value={since(supplier.createdAt)} />
          <Field label="Última actualización" value={since(supplier.updatedAt)} last />
        </View>

        <ToggleSupplier supplier={supplier} />
        <DeleteSupplier supplier={supplier} onDeleted={backToList} onDeactivated={() => undefined} />
      </ScrollView>
      <Notice />
    </View>
  );
}

function EditLink({ id }: { id: string }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Editar"
      onPress={() => router.push({ pathname: '/settings/suppliers/[id]/edit', params: { id } })}
      style={styles.link}>
      <Text style={[styles.linkText, { color: colors.successText }]}>Editar</Text>
    </Pressable>
  );
}

function Statistics({ supplierId }: { supplierId: string }) {
  const colors = useColors();
  const statistics = useSupplierStatistics(supplierId);
  const figures = statistics.data;

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textMuted }]}>
        Estadísticas de compras
      </Text>
      {statistics.isPending && <ActivityIndicator color={colors.primary} />}
      {statistics.isError && (
        <DetailCard>
          <ReadFailure read={statistics} />
        </DetailCard>
      )}
      {figures && (
        <View style={styles.grid}>
          <Figure label="Total compras" value={String(figures.totalPurchases)} />
          <Figure label="Total gastado" value={money.format(figures.totalSpent)} />
          <Figure label="Compra promedio" value={money.format(figures.averagePurchase)} />
          <Figure
            label="Última compra"
            value={figures.lastPurchaseDate ? since(figures.lastPurchaseDate) : 'Sin compras'}
          />
        </View>
      )}
    </View>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={[styles.figure, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.small, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

function RecentPurchases({ supplierId }: { supplierId: string }) {
  const colors = useColors();
  const purchases = useRecentSupplierPurchases(supplierId);

  return (
    <DetailCard>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
        Compras recientes
      </Text>
      {purchases.isPending && <ActivityIndicator color={colors.primary} />}
      {purchases.isError && <ReadFailure read={purchases} />}
      {purchases.data?.data.length === 0 && (
        <Text style={{ color: colors.textMuted }}>No hay compras registradas</Text>
      )}
      {purchases.data?.data.map((purchase) => (
        <Purchase key={purchase.id} purchase={purchase} />
      ))}
    </DetailCard>
  );
}

function badgeOf(status: SupplierPurchase['status'], colors: Colors) {
  if (status === 'RECEIVED') return { label: 'Recibido', background: colors.success, color: colors.successText };
  if (status === 'PENDING') return { label: 'Pendiente', background: colors.warning, color: colors.warningText };
  return { label: 'Cancelado', background: colors.track, color: colors.text };
}

function Purchase({ purchase }: { purchase: SupplierPurchase }) {
  const colors = useColors();
  const badge = badgeOf(purchase.status, colors);
  const total = money.format(purchase.total);
  const when = since(purchase.purchaseDate);

  return (
    <View
      accessible
      accessibilityLabel={`Compra ${purchase.purchaseNumber}, ${badge.label}, ${total}, ${when}`}
      style={[styles.purchase, { borderColor: colors.border }]}>
      <View style={styles.purchaseText}>
        <Text style={[styles.number, { color: colors.text }]}>Compra {purchase.purchaseNumber}</Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>{when}</Text>
      </View>
      <View style={styles.amount}>
        <Text style={[styles.total, { color: colors.text }]}>{total}</Text>
        <Text style={[styles.badge, { backgroundColor: badge.background, color: badge.color }]}>{badge.label}</Text>
      </View>
    </View>
  );
}

function Field({ label, value, last }: { label: string; value: string | null; last?: boolean }) {
  const colors = useColors();
  return (
    <View style={[styles.field, !last && { borderBottomWidth: 1, borderBottomColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.fieldValue, { color: colors.text }]}>{value || '—'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 480, alignSelf: 'center' },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  linkText: { fontSize: 16 },
  identity: { gap: 4 },
  name: { fontSize: 20, fontWeight: '700' },
  contact: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  contactName: { flexShrink: 1, fontSize: 14 },
  badge: { fontSize: 12, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 },
  section: { gap: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  figure: { flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 6 },
  small: { fontSize: 13 },
  value: { fontSize: 18, fontWeight: '700' },
  heading: { fontSize: 16, fontWeight: '600' },
  purchase: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderTopWidth: 1,
    paddingTop: 12,
  },
  purchaseText: { flex: 1, gap: 2 },
  number: { fontSize: 15 },
  amount: { alignItems: 'flex-end', gap: 4 },
  total: { fontSize: 15, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 14 },
  field: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 12 },
  label: { fontSize: 14 },
  fieldValue: { flex: 1, fontSize: 15, textAlign: 'right' },
});
