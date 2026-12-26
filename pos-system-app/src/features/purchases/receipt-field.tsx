import { File } from 'expo-file-system';
import { Image, type ImageSource } from 'expo-image';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CameraDenied, pickPhoto, PhotoProblem, type PhotoSource } from '@/features/products/pick-photo';
import { Sheet } from '@/features/products/sheet';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import {
  canAddReceipt,
  receiptCountLabel,
  receiptSizeProblem,
  RECEIPT_FULL_HINT,
  RECEIPT_HINT,
  type ReceiptState,
} from './receipt-photos';

const TILE_LABEL: Record<ReceiptState | 'sent', string | null> = {
  ready: null,
  uploading: 'Subiendo…',
  failed: 'No subió',
  sent: 'Lista',
};

export interface TileProps {
  id: string;
  source: ImageSource | null;
  imageLabel: string;
  state?: ReceiptState | 'sent';
  onOpen?: { label: string; press: () => void };
  onRemove?: { label: string; press: () => void };
}

export function ReceiptTile({ source, imageLabel, state = 'ready', onOpen, onRemove }: TileProps) {
  const colors = useColors();
  const overlay = TILE_LABEL[state];
  const picture = source ? (
    <Image accessibilityLabel={imageLabel} source={source} contentFit="cover" style={styles.image} />
  ) : (
    <View style={[styles.image, { backgroundColor: colors.track }]} />
  );
  return (
    <View style={[styles.tile, { borderColor: state === 'failed' ? colors.destructive : colors.border }]}>
      {onOpen ? (
        <Pressable accessibilityRole="button" accessibilityLabel={onOpen.label} onPress={onOpen.press} style={styles.image}>
          {picture}
        </Pressable>
      ) : (
        picture
      )}
      {overlay && (
        <View
          pointerEvents="none"
          style={[styles.overlay, { backgroundColor: state === 'failed' ? 'rgba(127,29,29,0.78)' : 'rgba(0,0,0,0.45)' }]}>
          {state === 'uploading' && <ActivityIndicator color="#ffffff" />}
          <Text style={styles.overlayText}>{overlay}</Text>
        </View>
      )}
      {onRemove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={onRemove.label}
          hitSlop={8}
          onPress={onRemove.press}
          style={styles.remove}>
          <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} tintColor="#ffffff" size={12} />
        </Pressable>
      )}
    </View>
  );
}

function SourceButton({ title, icon, disabled, onPress }: { title: string; icon: SymbolViewProps['name']; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.source, { borderColor: colors.border, backgroundColor: colors.card }, disabled && styles.dimmed]}>
      <SymbolView name={icon} tintColor={colors.text} size={18} />
      <Text style={[styles.sourceText, { color: colors.text }]}>{title}</Text>
    </Pressable>
  );
}

interface ReceiptFieldProps {
  count: number;
  tiles: ReactNode;
  disabled: boolean;
  canAdd?: boolean;
  onAdd: (uri: string) => void;
  notice?: ReactNode;
  hint?: string;
  title?: string;
}

export function ReceiptField({ count, tiles, disabled, canAdd = true, onAdd, notice, hint = RECEIPT_HINT, title = 'Soporte de pago' }: ReceiptFieldProps) {
  const colors = useColors();
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  async function pick(source: PhotoSource) {
    setProblem(null);
    setDenied(false);
    setPreview(null);
    try {
      const uri = await pickPhoto(
        source,
        () => setPreparing(true),
        (prepared) => {
          const tooBig = receiptSizeProblem(new File(prepared).size);
          if (tooBig) throw new PhotoProblem(tooBig);
        },
      );
      if (!uri) return;
      if (source === 'camera') setPreview(uri);
      else onAdd(uri);
    } catch (error) {
      if (error instanceof CameraDenied) setDenied(true);
      else setProblem(error instanceof PhotoProblem ? error.message : 'No se pudo preparar la foto. Intenta con otra');
    } finally {
      setPreparing(false);
    }
  }

  const full = !canAddReceipt(count);
  const busy = disabled || preparing;

  return (
    <View style={styles.field}>
      <View style={styles.label}>
        <View style={styles.labelText}>
          <Text style={[styles.labelMain, { color: colors.text }]}>{title}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 14 }}> (opcional)</Text>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 14 }}>{receiptCountLabel(count)}</Text>
      </View>
      {count > 0 && <View style={styles.tiles}>{tiles}</View>}
      {canAdd && !full && (
        <View style={styles.sources}>
          <SourceButton title="Tomar foto" icon={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }} disabled={busy} onPress={() => void pick('camera')} />
          <SourceButton title="Galería" icon={{ ios: 'photo', android: 'image', web: 'image' }} disabled={busy} onPress={() => void pick('library')} />
        </View>
      )}
      {preparing && <Text style={{ color: colors.textMuted, fontSize: 13 }}>Preparando la foto…</Text>}
      {problem ? (
        <View style={styles.problem}>
          <SymbolView name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }} tintColor={colors.destructive} size={16} />
          <Text accessibilityRole="alert" style={[styles.problemText, { color: colors.destructive }]}>
            {problem}
          </Text>
        </View>
      ) : (
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{full ? RECEIPT_FULL_HINT : canAdd ? hint : ''}</Text>
      )}
      {notice}
      {denied && (
        <Sheet title="POS no tiene permiso para la cámara" onClose={() => setDenied(false)}>
          <Text style={{ color: colors.text, fontSize: 15 }}>
            Para tomar la foto, abre <Text style={styles.bold}>Ajustes › POS Ágil › Cámara</Text> y actívala. Mientras tanto, puedes elegir una foto de la galería.
          </Text>
          <Button title="Abrir ajustes" onPress={() => void Linking.openSettings()} />
          <Button title="Usar la galería" variant="outline" onPress={() => void pick('library')} />
        </Sheet>
      )}
      {preview && (
        <Modal animationType="fade" onRequestClose={() => setPreview(null)}>
          <SafeAreaView style={styles.preview}>
            <Text accessibilityRole="header" style={styles.previewTitle}>
              Revisa la foto
            </Text>
            <Image accessibilityLabel="Foto tomada" source={{ uri: preview }} contentFit="contain" style={styles.previewImage} />
            <Text style={styles.previewAsk}>¿Se leen bien el monto y la firma?</Text>
            <View style={styles.sources}>
              <Pressable accessibilityRole="button" accessibilityLabel="Repetir" onPress={() => void pick('camera')} style={[styles.source, styles.previewRepeat]}>
                <SymbolView name={{ ios: 'arrow.triangle.2.circlepath', android: 'refresh', web: 'refresh' }} tintColor="#ffffff" size={18} />
                <Text style={styles.previewRepeatText}>Repetir</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Usar foto"
                onPress={() => {
                  onAdd(preview);
                  setPreview(null);
                }}
                style={[styles.source, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                <Text style={[styles.sourceText, { color: colors.primaryText }]}>Usar foto</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  labelText: { flexDirection: 'row', alignItems: 'baseline' },
  labelMain: { fontSize: 14, fontWeight: '500' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: 86, height: 106, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 4 },
  overlayText: { color: '#ffffff', fontSize: 13, fontWeight: '600' },
  remove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sources: { flexDirection: 'row', gap: 12 },
  source: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
  },
  sourceText: { fontSize: 16, fontWeight: '500' },
  dimmed: { opacity: 0.5 },
  problem: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  problemText: { flex: 1, fontSize: 13 },
  bold: { fontWeight: '700' },
  preview: { flex: 1, backgroundColor: '#09090b', padding: 16, gap: 16 },
  previewTitle: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  previewImage: { flex: 1, borderRadius: 16 },
  previewAsk: { color: '#d4d4d8', fontSize: 14, textAlign: 'center' },
  previewRepeat: { borderColor: '#3f3f46' },
  previewRepeatText: { color: '#ffffff', fontSize: 16, fontWeight: '500' },
});
