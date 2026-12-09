import { ApiClientError } from '@pos/api-client';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { useTaxonomy, type TaxonomyKind } from './use-taxonomy';

/** A category or a brand picked as a filter. */
export interface Choice {
  id: string;
  name: string;
}

const TEXT = {
  category: { title: 'Elegir categoría', list: 'Lista de categorías', all: 'Todas las categorías', empty: 'No hay categorías' },
  brand: { title: 'Elegir marca', list: 'Lista de marcas', all: 'Todas las marcas', empty: 'No hay marcas' },
} as const;

interface FilterPickerProps {
  kind: TaxonomyKind;
  selected: Choice | null;
  /** `null` removes the filter. */
  onSelect: (choice: Choice | null) => void;
  onClose: () => void;
}

/** A sheet with the categories or the brands of the organization, and a way to remove the filter. */
export function FilterPicker({ kind, selected, onSelect, onClose }: FilterPickerProps) {
  const colors = useColors();
  const text = TEXT[kind];
  const options = useTaxonomy(kind, true);
  const items = options.data?.pages.flatMap((page) => page.data) ?? [];
  const failure = options.error instanceof ApiClientError ? options.error.message : OFFLINE_MESSAGE;

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View accessibilityLabel={text.title} style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {text.title}
          </Text>

          {options.isError && items.length === 0 ? (
            <View style={styles.message}>
              <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.destructive }]}>
                {failure}
              </Text>
              <Button title="Reintentar" loading={options.isFetching} onPress={() => void options.refetch()} />
            </View>
          ) : (
            <FlatList
              accessibilityLabel={text.list}
              data={items}
              keyExtractor={(item) => item.id}
              ListHeaderComponent={
                <Option label={text.all} selected={selected === null} onPress={() => onSelect(null)} />
              }
              renderItem={({ item }) => (
                <Option
                  label={item.name}
                  selected={selected?.id === item.id}
                  onPress={() => onSelect({ id: item.id, name: item.name })}
                />
              )}
              onEndReachedThreshold={0.5}
              onEndReached={() => {
                if (options.hasNextPage && !options.isFetchingNextPage) void options.fetchNextPage();
              }}
              ListEmptyComponent={
                options.isPending ? (
                  <ActivityIndicator color={colors.primary} style={styles.loading} />
                ) : (
                  <Text style={[styles.empty, { color: colors.textMuted }]}>{text.empty}</Text>
                )
              }
              ListFooterComponent={
                options.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : undefined
              }
            />
          )}

          <Button title="Cerrar" variant="outline" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function Option({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.option, { borderColor: colors.border }]}>
      <Text style={[styles.optionText, { color: colors.text, fontWeight: selected ? '600' : '400' }]}>{label}</Text>
      {selected && <Text style={{ color: colors.primary }}>✓</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '75%',
    gap: 12,
    padding: 16,
    borderWidth: 1,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  title: { fontSize: 17, fontWeight: '600' },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: 1 },
  optionText: { flex: 1, fontSize: 15 },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  message: { gap: 16, paddingVertical: 16 },
  messageText: { fontSize: 14 },
});
