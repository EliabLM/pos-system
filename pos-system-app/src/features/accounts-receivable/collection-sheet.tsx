import * as Clipboard from 'expo-clipboard';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { FormSheet } from '@/features/purchases/form-sheet';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { Banner, Bold } from './abono-parts';
import {
  collectionErrorText,
  collectionHint,
  collectionOpenedText,
  collectionOpenLabel,
  collectionPanelOf,
  collectionRecordFailedText,
  collectionUnavailableText,
  noWhatsAppDetail,
  noWhatsAppTitle,
  whatsAppLink,
} from './collection';
import { useCollectionMessage, useRecordCollectionOpened } from './use-collection';

export function CollectionSheet({ customerId, name, onClose }: { customerId: string; name: string; onClose: () => void }) {
  const colors = useColors();
  const { data, isFetching, isError, refetch } = useCollectionMessage(customerId);
  const record = useRecordCollectionOpened(customerId);
  const [installed, setInstalled] = useState(true);
  const opening = useRef(false);
  const panel = collectionPanelOf({ data, isError });
  const preview = panel === 'ready' && data?.phone && data.message ? { ...data, phone: data.phone, message: data.message } : null;

  const open = async () => {
    if (!preview || opening.current) return;
    opening.current = true;
    try {
      await Linking.openURL(whatsAppLink(preview));
    } catch {
      setInstalled(false);
      opening.current = false;
      return;
    }
    onClose();
    try {
      await record.mutateAsync();
      announce(collectionOpenedText(preview.customer.firstName));
    } catch {
      announce(collectionRecordFailedText);
    }
  };

  const copy = async () => {
    if (!preview) return;
    const copied = await Clipboard.setStringAsync(preview.message).catch(() => false);
    announce(copied ? 'Mensaje copiado' : 'No se pudo copiar el mensaje. Inténtalo de nuevo');
  };

  return (
    <FormSheet title="Cobrar por WhatsApp" onClose={onClose}>
      {preview ? (
        <>
          {!installed && (
            <Banner tone="danger">
              <Bold>{noWhatsAppTitle}</Bold> {noWhatsAppDetail}
            </Banner>
          )}
          {installed &&
            preview.warnings.map((warning) => (
              <Banner key={warning.kind} tone="warning">
                <Bold>{warning.title}</Bold> {warning.detail}
              </Banner>
            ))}
          {installed && (
            <View style={styles.field}>
              <Text style={[styles.caption, { color: colors.textMuted }]}>Para</Text>
              <Text style={[styles.recipient, { color: colors.text }]}>{`${name} · ${preview.phoneLabel ?? preview.phone}`}</Text>
            </View>
          )}
          <View style={styles.field}>
            {installed && <Text style={[styles.caption, { color: colors.textMuted }]}>Mensaje</Text>}
            <Text selectable style={[styles.message, { backgroundColor: colors.track, color: colors.text }]}>
              {preview.message}
            </Text>
            {installed && <Text style={[styles.caption, { color: colors.textMuted }]}>{collectionHint}</Text>}
          </View>
          {installed ? (
            <Button title={collectionOpenLabel(preview.warnings)} loading={isFetching || record.isPending} onPress={() => void open()} />
          ) : (
            <Button title="Copiar mensaje" variant="outline" onPress={() => void copy()} />
          )}
        </>
      ) : panel === 'error' ? (
        <View style={styles.field}>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {collectionErrorText}
          </Text>
          <Button title="Reintentar" variant="outline" loading={isFetching} onPress={() => void refetch()} />
        </View>
      ) : panel === 'unavailable' ? (
        <Text style={{ color: colors.textMuted }}>{collectionUnavailableText}</Text>
      ) : (
        <ActivityIndicator accessibilityLabel="Preparando el mensaje" color={colors.primary} style={styles.loading} />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  loading: { paddingVertical: 24 },
  caption: { fontSize: 13 },
  recipient: { fontSize: 16 },
  message: { fontSize: 16, borderRadius: radius.control, padding: 12, overflow: 'hidden' },
});
