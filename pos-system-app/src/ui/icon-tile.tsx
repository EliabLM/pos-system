import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { radius } from './theme';

interface IconTileProps {
  name: SymbolViewProps['name'];
  color: string;
  background: string;
}

export function IconTile({ name, color, background }: IconTileProps) {
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.tile, { backgroundColor: background }]}>
      <SymbolView name={name} tintColor={color} size={20} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { width: 36, height: 36, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
});
