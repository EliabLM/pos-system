import type { ExpenseCategory } from '@pos/dto-types';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';

export function CategoryActions({
  category,
  onRename,
  onToggle,
  onDelete,
  onClose,
}: {
  category: ExpenseCategory;
  onRename: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [confirming, setConfirming] = useState(false);

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Cerrar" style={styles.backdrop} onPress={onClose} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
        {confirming ? (
          <>
            <Text accessibilityRole="header" style={[styles.question, { color: colors.text }]}>
              ¿Borrar {category.name}? Solo se borra si no tiene gastos.
            </Text>
            <Button title="Sí, borrar" variant="destructive" onPress={onDelete} />
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              {category.name}
            </Text>
            <View>
              <Action title="Renombrar" icon={{ ios: 'pencil', android: 'edit', web: 'edit' }} onPress={onRename} />
              <Action
                title={category.isActive ? 'Desactivar' : 'Activar'}
                icon={{ ios: 'tag', android: 'sell', web: 'sell' }}
                onPress={onToggle}
              />
              <Action
                title="Borrar"
                icon={{ ios: 'trash', android: 'delete', web: 'delete' }}
                destructive
                onPress={() => setConfirming(true)}
              />
            </View>
          </>
        )}
        <Button title="Cancelar" variant="outline" onPress={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

function Action({
  title,
  icon,
  destructive = false,
  onPress,
}: {
  title: string;
  icon: SymbolViewProps['name'];
  destructive?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const color = destructive ? colors.destructive : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={[styles.action, { borderTopColor: colors.border }]}>
      <View style={[styles.icon, { backgroundColor: colors.page }]}>
        <SymbolView name={icon} tintColor={color} size={18} />
      </View>
      <Text style={[styles.actionText, { color }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    padding: 16,
    gap: 12,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  title: { fontSize: 18, fontWeight: '600' },
  question: { fontSize: 17, fontWeight: '600' },
  action: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1 },
  icon: { width: 36, height: 36, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, flexShrink: 1 },
});
