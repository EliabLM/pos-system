import { StyleSheet, Text } from 'react-native';

import { useColors } from '@/ui/theme';
import { count } from '../format';

export const customers = (total: number) => count(total, 'cliente', 'clientes');

export function NoPurchases() {
  const colors = useColors();
  return (
    <Text style={[styles.text, { color: colors.textMuted }]}>No hay datos de clientes para el período seleccionado</Text>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 14, textAlign: 'center', paddingVertical: 16 },
});
