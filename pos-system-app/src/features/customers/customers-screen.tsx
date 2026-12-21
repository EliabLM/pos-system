import { ApiClientError } from '@pos/api-client';
import type { Customer } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { useSettled } from '@/features/products/use-products';
import { useKnownRole } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { documentTypeLabel, fullName, initials } from './format';
import { PAGE_SIZE, useCustomers, type CustomerStatus } from './use-customers';

const STATUSES: { value: CustomerStatus; label: string }[] = [
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Inactivos' },
  { value: 'all', label: 'Todos' },
];

export function CustomersScreen() {
  const colors = useColors();
  const [typed, setTyped] = useState('');
  const search = useSettled(typed.trim());
  const owner = useKnownRole() === 'OWNER';
  const [status, setStatus] = useState<CustomerStatus>('active');
  const customers = useCustomers(search, status);
  const items = customers.data?.pages.flatMap((page) => page.data) ?? [];

  const failure = customers.error instanceof ApiClientError ? customers.error.message : OFFLINE_MESSAGE;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <View style={styles.searchBar}>
        <TextInput
          accessibilityLabel="Buscar clientes"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          placeholder="Buscar por nombre, documento o teléfono"
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          value={typed}
          onChangeText={setTyped}
          style={[styles.search, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}
        />
      </View>

      {owner && (
        <View style={styles.statuses}>
          {STATUSES.map(({ value, label }) => {
            const selected = status === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
                onPress={() => setStatus(value)}
                style={[
                  styles.chip,
                  {
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.accentSoft : colors.card,
                  },
                ]}>
                <Text style={[styles.chipText, { color: selected ? colors.successText : colors.text }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {customers.isError && items.length > 0 && (
        <View style={styles.banner}>
          <Text accessibilityRole="alert" style={[styles.bannerText, { color: colors.destructive }]}>
            {failure}
          </Text>
          <Button
            title="Reintentar"
            loading={customers.isFetching}
            onPress={() => void (customers.isFetchNextPageError ? customers.fetchNextPage() : customers.refetch())}
          />
        </View>
      )}

      {customers.isError && items.length === 0 ? (
        <View style={styles.message}>
          <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.destructive }]}>
            {failure}
          </Text>
          <Button title="Reintentar" loading={customers.isFetching} onPress={() => void customers.refetch()} />
        </View>
      ) : (
        <FlatList
          accessibilityLabel="Lista de clientes"
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item, index }) => (
            <CustomerRow customer={item} first={index === 0} last={index === items.length - 1} />
          )}
          contentContainerStyle={styles.list}
          initialNumToRender={PAGE_SIZE}
          keyboardShouldPersistTaps="handled"
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (customers.hasNextPage && !customers.isFetchingNextPage && !customers.isError) void customers.fetchNextPage();
          }}
          refreshing={customers.isRefetching && !customers.isFetchingNextPage}
          onRefresh={() => void customers.refetch()}
          ListEmptyComponent={
            customers.isPending ? (
              <ActivityIndicator color={colors.primary} style={styles.loading} />
            ) : (
              <Text style={[styles.empty, { color: colors.textMuted }]}>
                {search ? 'Sin resultados para la búsqueda' : 'No hay clientes'}
              </Text>
            )
          }
          ListFooterComponent={
            customers.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : undefined
          }
        />
      )}
      <Notice />
    </View>
  );
}

function CustomerRow({ customer, first, last }: { customer: Customer; first: boolean; last: boolean }) {
  const colors = useColors();
  const name = fullName(customer);
  const document = customer.document
    ? [documentTypeLabel(customer.documentType), customer.document].filter(Boolean).join(' ')
    : null;
  const line = [document, customer.phone].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={() => router.push({ pathname: '/customers/[id]', params: { id: customer.id } })}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.firstRow,
        last && styles.lastRow,
      ]}>
      <View style={[styles.avatar, { backgroundColor: colors.page, borderColor: colors.border }]}>
        <Text style={[styles.initials, { color: colors.text }]}>{initials(customer)}</Text>
      </View>
      <View style={styles.details}>
        <Text numberOfLines={2} style={[styles.name, { color: colors.text }]}>
          {name}
        </Text>
        {line !== '' && <Text numberOfLines={2} style={[styles.line, { color: colors.textMuted }]}>{line}</Text>}
      </View>
      {!customer.isActive && <Text style={[styles.badge, { color: colors.textMuted, backgroundColor: colors.page }]}>Inactivo</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  searchBar: { padding: 16, paddingBottom: 8 },
  search: { minHeight: 44, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  statuses: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  chip: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  chipText: { fontSize: 14, fontWeight: '500' },
  list: { padding: 16, paddingTop: 4, flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderTopWidth: 0, padding: 12 },
  firstRow: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  lastRow: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 14, fontWeight: '600' },
  details: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  line: { fontSize: 13 },
  badge: { fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  banner: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  bannerText: { fontSize: 14 },
  message: { padding: 24, gap: 16 },
  messageText: { fontSize: 14 },
});
