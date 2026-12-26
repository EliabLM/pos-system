import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Sheet } from '@/features/products/sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import type { PaymentReceipt } from './receipt-photos';
import { useReceiptImage } from './use-receipt-photos';
import { ZoomableImage } from './zoomable-image';

export interface RemoveReceipt {
  mutate: (receiptId: string, options: { onSuccess: () => void }) => void;
  isPending: boolean;
  error: Error | null;
}

export const PAYMENT_REMOVE_NOTE =
  'Deja de verse en este pago. El pago no cambia. Si el pago está repartido entre varias compras, deja de verse en todas. Queda en la Bitácora.';

export function RemoveReceiptSheet({
  receipt,
  remove,
  note,
  onClose,
}: {
  receipt: PaymentReceipt;
  remove: RemoveReceipt;
  note: string;
  onClose: () => void;
}) {
  const colors = useColors();
  return (
    <Sheet title="¿Quitar esta foto?" onClose={onClose}>
      <Text style={{ color: colors.textMuted, fontSize: 14 }}>{note}</Text>
      {remove.error && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(remove.error)}
        </Text>
      )}
      <Button title="Quitar foto" variant="destructive" loading={remove.isPending} onPress={() => remove.mutate(receipt.id, { onSuccess: onClose })} />
      <Button title="No" variant="outline" disabled={remove.isPending} onPress={onClose} />
    </Sheet>
  );
}

interface ReceiptViewerProps {
  receipts: PaymentReceipt[];
  remove: RemoveReceipt;
  note?: string;
  subtitle: string;
  start: number;
  onClose: () => void;
}

export function ReceiptViewer({ receipts, remove, note = PAYMENT_REMOVE_NOTE, subtitle, start, onClose }: ReceiptViewerProps) {
  const colors = useColors();
  const [position, setPosition] = useState(start);
  const [removing, setRemoving] = useState(false);
  const index = Math.min(position, receipts.length - 1);
  const current = receipts[index];
  const image = useReceiptImage(current?.url ?? '');
  const move = (step: -1 | 1) => setPosition(Math.min(receipts.length - 1, Math.max(0, index + step)));

  if (!current) return null;

  return (
    <Modal animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaView style={styles.root}>
          <View style={styles.header}>
            <Pressable accessibilityRole="button" accessibilityLabel="Cerrar visor" hitSlop={8} onPress={onClose} style={styles.icon}>
              <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} tintColor="#ffffff" size={20} />
            </Pressable>
            <View style={styles.title}>
              <Text accessibilityRole="header" style={styles.count}>
                {`${index + 1} de ${receipts.length}`}
              </Text>
              <Text style={styles.subtitle}>{subtitle}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Quitar esta foto" hitSlop={8} onPress={() => setRemoving(true)} style={styles.icon}>
              <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={colors.destructive} size={20} />
            </Pressable>
          </View>
          <View style={styles.stage}>
            {image && <ZoomableImage key={current.id} source={image} label={`Foto ${index + 1} de ${receipts.length}, a pantalla completa`} onSwipe={move} />}
            {index > 0 && (
              <Pressable accessibilityRole="button" accessibilityLabel="Foto anterior" onPress={() => move(-1)} style={[styles.step, styles.before]}>
                <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} tintColor="#ffffff" size={20} />
              </Pressable>
            )}
            {index < receipts.length - 1 && (
              <Pressable accessibilityRole="button" accessibilityLabel="Foto siguiente" onPress={() => move(1)} style={[styles.step, styles.after]}>
                <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} tintColor="#ffffff" size={20} />
              </Pressable>
            )}
          </View>
          <View style={styles.footer}>
            <View style={styles.dots}>
              {receipts.map((receipt, dot) => (
                <View key={receipt.id} style={[styles.dot, { backgroundColor: dot === index ? '#ffffff' : '#52525b' }]} />
              ))}
            </View>
            <Text style={styles.hint}>Pellizca o toca dos veces para acercar. Desliza para ver la otra.</Text>
          </View>
          {removing && <RemoveReceiptSheet receipt={current} remove={remove} note={note} onClose={() => setRemoving(false)} />}
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090b' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, gap: 2 },
  count: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  subtitle: { color: '#a1a1aa', fontSize: 13 },
  stage: { flex: 1, overflow: 'hidden' },
  step: {
    position: 'absolute',
    top: '45%',
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  before: { left: 8 },
  after: { right: 8 },
  footer: { alignItems: 'center', gap: 12, padding: 16 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hint: { color: '#a1a1aa', fontSize: 13, textAlign: 'center' },
});
