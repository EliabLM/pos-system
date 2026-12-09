import { ApiClientError } from '@pos/api-client';
import type { Customer } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useSettled } from '@/features/products/use-products';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { documentTypeLabel, fullName } from './format';
import { PAGE_SIZE, useCustomers } from './use-customers';

export function CustomersScreen() {
  const colors = useColors();
  const [typed, setTyped] = useState('');
  const search = useSettled(typed.trim());
  const customers = useCustomers(search);
  const items = customers.data?.pages.flatMap((page) => page.data) ?? [];

  // An answer of the API says why; anything else is the connection.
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

      {customers.isError && items.length > 0 && (
        // The list stays: only what failed (a refresh or the next page) is offered again.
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
          renderItem={({ item }) => <CustomerRow customer={item} />}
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
    </View>
  );
}

function CustomerRow({ customer }: { customer: Customer }) {
  const colors = useColors();
  const name = fullName(customer);
  const document = customer.document
    ? [documentTypeLabel(customer.documentType), customer.document].filter(Boolean).join(' ')
    : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={() => router.push({ pathname: '/customers/[id]', params: { id: customer.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[styles.avatar, { backgroundColor: colors.page }]}>
        <Text style={[styles.initial, { color: colors.textMuted }]}>{customer.firstName.charAt(0).toUpperCase()}</Text>
      </View>
      <View style={styles.details}>
        <Text numberOfLines={2} style={[styles.name, { color: colors.text }]}>
          {name}
        </Text>
        {document && <Text numberOfLines={1} style={[styles.line, { color: colors.textMuted }]}>{document}</Text>}
        {customer.phone && <Text numberOfLines={1} style={[styles.line, { color: colors.textMuted }]}>{customer.phone}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  searchBar: { padding: 16, paddingBottom: 8 },
  search: { minHeight: 44, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  list: { padding: 16, paddingTop: 8, gap: 8, flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 12 },
  avatar: { width: 48, height: 48, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 18, fontWeight: '600' },
  details: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  line: { fontSize: 13 },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  banner: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  bannerText: { fontSize: 14 },
  message: { padding: 24, gap: 16 },
  messageText: { fontSize: 14 },
});
