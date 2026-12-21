import type { StockMovement } from '@pos/dto-types';
import { StyleSheet, Text } from 'react-native';

import { radius, useColors } from '@/ui/theme';
import { changeOf, typeLabel, type MovementType } from './format';

export function useChangeColor() {
  const colors = useColors();
  return (movement: StockMovement) => {
    const change = changeOf(movement);
    if (movement.type === 'ADJUSTMENT' || change === 0) return colors.text;
    return change > 0 ? colors.primary : colors.destructive;
  };
}

export function TypeBadge({ type }: { type: MovementType }) {
  const colors = useColors();
  const color = type === 'IN' ? colors.primary : type === 'OUT' ? colors.destructive : colors.text;
  return <Text style={[styles.badge, { color, borderColor: color }]}>{typeLabel(type)}</Text>;
}

const styles = StyleSheet.create({
  badge: {
    fontSize: 12,
    fontWeight: '600',
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 6,
    overflow: 'hidden',
  },
});
