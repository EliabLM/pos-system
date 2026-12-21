import { Pressable, StyleSheet, Text } from 'react-native';

import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { Sheet } from './sheet';
import type { ProductStatus } from './use-products';

export const STATUS_LABELS: Record<ProductStatus, string> = {
  active: 'Activos',
  inactive: 'Desactivados',
  all: 'Todos',
};

const STATUSES: ProductStatus[] = ['active', 'inactive', 'all'];

interface StatusPickerProps {
  selected: ProductStatus;
  onSelect: (status: ProductStatus) => void;
  onClose: () => void;
}

export function StatusPicker({ selected, onSelect, onClose }: StatusPickerProps) {
  const colors = useColors();
  return (
    <Sheet title="Elegir estado" onClose={onClose}>
      {STATUSES.map((status) => (
        <Pressable
          key={status}
          accessibilityRole="button"
          accessibilityLabel={STATUS_LABELS[status]}
          accessibilityState={{ selected: selected === status }}
          onPress={() => onSelect(status)}
          style={[styles.option, { borderColor: colors.border }]}>
          <Text style={[styles.text, { color: colors.text, fontWeight: selected === status ? '600' : '400' }]}>
            {STATUS_LABELS[status]}
          </Text>
          {selected === status && <Text style={{ color: colors.primary }}>✓</Text>}
        </Pressable>
      ))}
      <Button title="Cerrar" variant="outline" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: 1 },
  text: { flex: 1, fontSize: 15 },
});
