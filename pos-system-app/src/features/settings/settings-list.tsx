import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ReadFailure } from '@/features/customers/read-failure';
import { Notice } from '@/features/expenses/notice';
import { radius, useColors } from '@/ui/theme';

const STATUSES = [
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Inactivos' },
  { value: 'all', label: 'Todos' },
] as const;

type Status = (typeof STATUSES)[number]['value'];

interface Listed {
  id: string;
  name: string;
  isActive: boolean;
}

interface Read<Item> {
  data: Item[] | undefined;
  error: Error | null;
  isError: boolean;
  isPending: boolean;
  isFetching: boolean;
  isRefetching: boolean;
  refetch: () => unknown;
}

interface SettingsListProps<Item extends Listed> {
  title: string;
  intro: string;
  note?: string | undefined;
  read: Read<Item>;
  matches: (item: Item, wanted: string) => boolean;
  subtitle: (item: Item) => string;
  onNew: () => void;
  onOpen: (item: Item) => void;
}

export function SettingsList<Item extends Listed>({
  title,
  intro,
  note,
  read,
  matches,
  subtitle,
  onNew,
  onOpen,
}: SettingsListProps<Item>) {
  const colors = useColors();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status>('active');
  const wanted = search.trim().toLocaleLowerCase('es');
  const items = (read.data ?? []).filter(
    (item) => (status === 'all' || item.isActive === (status === 'active')) && matches(item, wanted),
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title, headerRight: () => <NewLink onPress={onNew} /> }} />
      <FlatList
        accessibilityLabel={`Lista de ${title.toLocaleLowerCase('es')}`}
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <Row
            item={item}
            subtitle={subtitle(item)}
            first={index === 0}
            last={index === items.length - 1}
            onPress={() => onOpen(item)}
          />
        )}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={read.isRefetching}
        onRefresh={() => void read.refetch()}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.small, { color: colors.textMuted }]}>{intro}</Text>
            <TextInput
              accessibilityLabel="Buscar por nombre"
              autoCorrect={false}
              clearButtonMode="while-editing"
              placeholder="Buscar por nombre"
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              value={search}
              onChangeText={setSearch}
              style={[styles.search, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}
            />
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
            {read.error && <ReadFailure read={{ ...read, error: read.error }} />}
          </View>
        }
        ListEmptyComponent={
          read.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : read.data ? (
            <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.name, { color: colors.text }]}>Sin registros</Text>
              {wanted !== '' && (
                <Text style={[styles.small, { color: colors.textMuted }]}>Ningún resultado para «{search.trim()}».</Text>
              )}
            </View>
          ) : undefined
        }
        ListFooterComponent={
          note ? (
            <View style={[styles.note, { borderColor: colors.border }]}>
              <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.textMuted} size={16} />
              <Text style={[styles.noteText, { color: colors.textMuted }]}>{note}</Text>
            </View>
          ) : undefined
        }
      />
      <Notice />
    </View>
  );
}

function NewLink({ onPress }: { onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Nuevo"
      onPress={onPress}
      style={styles.link}>
      <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} tintColor={colors.successText} size={18} />
      <Text style={[styles.linkText, { color: colors.successText }]}>Nuevo</Text>
    </Pressable>
  );
}

interface RowProps {
  item: Listed;
  subtitle: string;
  first: boolean;
  last: boolean;
  onPress: () => void;
}

function Row({ item, subtitle, first, last, onPress }: RowProps) {
  const colors = useColors();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[item.name, subtitle, !item.isActive && 'Inactivo'].filter(Boolean).join(', ')}
      onPress={onPress}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.firstRow,
        last && styles.lastRow,
      ]}>
      <View style={styles.details}>
        <Text style={[styles.name, { color: item.isActive ? colors.text : colors.textMuted }]}>{item.name}</Text>
        {subtitle !== '' && <Text style={[styles.small, { color: colors.textMuted }]}>{subtitle}</Text>}
      </View>
      {!item.isActive && (
        <Text style={[styles.badge, { color: colors.text, backgroundColor: colors.page }]}>Inactivo</Text>
      )}
      <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 16, width: '100%', maxWidth: 480, alignSelf: 'center' },
  header: { gap: 12, paddingBottom: 12 },
  small: { fontSize: 13 },
  search: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  statuses: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  chipText: { fontSize: 14, fontWeight: '500' },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  linkText: { fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderTopWidth: 0, padding: 14 },
  firstRow: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  lastRow: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  details: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 16, fontWeight: '500' },
  badge: { fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  chevron: { fontSize: 22 },
  loading: { padding: 24 },
  empty: { alignItems: 'center', gap: 6, padding: 24, borderWidth: 1, borderRadius: radius.card },
  note: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    padding: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: radius.card,
  },
  noteText: { flex: 1, fontSize: 13 },
});
