import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useStores } from '@/features/sales/use-sales';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';

export interface StoreChoice {
  id: string;
  name: string;
}

const ALL = 'Todas las tiendas';

/** The owner's choice of store, in a sheet like the filters of Productos. `null`: all of them. */
export function StoreSelector({ selected, onSelect }: { selected: StoreChoice | null; onSelect: (store: StoreChoice | null) => void }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const stores = useStores(open);
  const name = selected?.name ?? ALL;

  const pick = (store: StoreChoice | null) => {
    onSelect(store);
    setOpen(false);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tienda: ${name}. Cambiar`}
        onPress={() => setOpen(true)}
        style={[styles.button, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <Text numberOfLines={1} style={[styles.buttonText, { color: colors.text }]}>
          {name}
        </Text>
        <Text style={{ color: colors.textMuted }}>▾</Text>
      </Pressable>

      {open && (
        <Modal visible animationType="slide" transparent onRequestClose={() => setOpen(false)}>
          <View style={styles.backdrop}>
            <View accessibilityLabel="Elegir tienda" style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                Tienda
              </Text>
              <ScrollView>
                <Option label={ALL} selected={!selected} onPress={() => pick(null)} />
                {stores.data?.map((store) => (
                  <Option
                    key={store.id}
                    label={store.name}
                    selected={selected?.id === store.id}
                    onPress={() => pick({ id: store.id, name: store.name })}
                  />
                ))}
              </ScrollView>
              {stores.isPending && <ActivityIndicator color={colors.primary} />}
              {stores.isError && !stores.data && (
                <>
                  <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
                    {failureOf(stores.error)}
                  </Text>
                  <Button title="Reintentar" loading={stores.isFetching} onPress={() => void stores.refetch()} />
                </>
              )}
              <Button title="Cerrar" variant="outline" onPress={() => setOpen(false)} />
            </View>
          </View>
        </Modal>
      )}
    </>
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
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
  },
  buttonText: { fontSize: 14, flexShrink: 1 },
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
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderTopWidth: 1 },
  optionText: { flex: 1, fontSize: 15 },
  error: { fontSize: 14 },
});
