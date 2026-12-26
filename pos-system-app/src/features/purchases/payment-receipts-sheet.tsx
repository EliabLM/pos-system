import type { Purchase } from '@pos/dto-types';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { FormSheet } from './form-sheet';
import { purchaseMoney } from './purchase-payments';
import { notUploadedText, type LocalReceipt, type PaymentReceipt } from './receipt-photos';
import { ReceiptField, ReceiptTile } from './receipt-field';
import { PAYMENT_REMOVE_NOTE, RemoveReceiptSheet, ReceiptViewer, type RemoveReceipt } from './receipt-viewer';
import { purchaseDayOf } from './status';
import { useReceiptImage, useReceiptPhotos, useReceiptsEnabled, useRemoveReceipt, type useReceiptUploads } from './use-receipt-photos';

export const shortDay = (day: string) => {
  const text = purchaseDayOf(day);
  return text.endsWith(` ${new Date().getFullYear()}`) ? text.slice(0, -5) : text;
};

function SavedTile({
  url,
  position,
  total,
  onOpen,
  onRemove,
  editable,
}: {
  url: string;
  position: number;
  total: number;
  onOpen: () => void;
  onRemove: () => void;
  editable: boolean;
}) {
  const image = useReceiptImage(url);
  return (
    <ReceiptTile
      id={url}
      source={image}
      imageLabel={`Foto ${position}`}
      onOpen={{ label: `Ver foto ${position} de ${total}`, press: onOpen }}
      onRemove={editable ? { label: `Quitar foto ${position}`, press: onRemove } : undefined}
    />
  );
}

export type ReceiptUploads<Target> = ReturnType<typeof useReceiptUploads<Target>>;

interface ReceiptsSheetProps<Target> {
  title: string;
  subtitle: string;
  saved: PaymentReceipt[];
  target: Target;
  photos: ReceiptUploads<Target>;
  remove: RemoveReceipt;
  removeNote: string;
  fieldTitle?: string;
  hint?: string;
  onClose: () => void;
}

export function ReceiptsSheet<Target>({
  title,
  subtitle,
  saved,
  target,
  photos,
  remove,
  removeNote,
  fieldTitle,
  hint,
  onClose,
}: ReceiptsSheetProps<Target>) {
  const colors = useColors();
  const enabled = useReceiptsEnabled();
  const [viewing, setViewing] = useState<number | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const pending = photos.photos;
  const toRemove = saved.find((receipt) => receipt.id === removing);

  async function attach(uri: string) {
    const photo = photos.add(uri);
    await photos.send([target], [photo]);
    photos.clearSent();
  }

  const retry = async (failed: LocalReceipt[]) => {
    await photos.send([target], failed);
    photos.clearSent();
  };

  return (
    <FormSheet title={title} locked={photos.uploading} onClose={onClose}>
      <Text style={{ color: colors.textMuted, fontSize: 15 }}>{subtitle}</Text>
      <ReceiptField
        title={fieldTitle}
        hint={hint}
        count={saved.length + pending.length}
        disabled={photos.uploading}
        canAdd={enabled}
        onAdd={(uri) => void attach(uri)}
        tiles={
          <>
            {saved.map((receipt, position) => (
              <SavedTile
                key={receipt.id}
                url={receipt.url}
                position={position + 1}
                total={saved.length}
                editable={enabled && !photos.uploading}
                onOpen={() => setViewing(position)}
                onRemove={() => setRemoving(receipt.id)}
              />
            ))}
            {pending.map((photo, position) => (
              <ReceiptTile
                key={photo.id}
                id={photo.id}
                source={{ uri: photo.uri }}
                imageLabel={`Foto nueva ${position + 1}`}
                state={photo.state}
                onRemove={photo.state === 'failed' ? { label: `Quitar foto nueva ${position + 1}`, press: () => photos.remove(photo.id) } : undefined}
              />
            ))}
          </>
        }
        notice={
          photos.failed > 0 ? (
            <View style={{ gap: 8 }}>
              <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 14 }}>
                {notUploadedText(photos.failed)}
              </Text>
              <Button
                title={photos.uploading ? 'Reintentando…' : 'Reintentar la foto'}
                loading={photos.uploading}
                onPress={() => void retry(pending.filter((photo) => photo.state === 'failed'))}
              />
            </View>
          ) : saved.length > 0 ? (
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Toca una foto para verla en grande.</Text>
          ) : null
        }
      />
      {viewing !== null && saved.length > 0 && (
        <ReceiptViewer receipts={saved} remove={remove} note={removeNote} subtitle={subtitle} start={viewing} onClose={() => setViewing(null)} />
      )}
      {toRemove && <RemoveReceiptSheet receipt={toRemove} remove={remove} note={removeNote} onClose={() => setRemoving(null)} />}
    </FormSheet>
  );
}

export function PaymentReceiptsSheet({ purchase, paymentId, onClose }: { purchase: Purchase; paymentId: string; onClose: () => void }) {
  const photos = useReceiptPhotos();
  const remove = useRemoveReceipt(purchase.id, paymentId);
  const payment = purchase.payments.find((item) => item.id === paymentId);
  if (!payment) return null;
  return (
    <ReceiptsSheet
      title="Soporte del pago"
      subtitle={`${payment.paymentMethod.name} · ${shortDay(payment.paymentDate)} · ${purchaseMoney(payment.amount)}`}
      saved={payment.receipts}
      target={{ purchaseId: purchase.id, paymentId }}
      photos={photos}
      remove={remove}
      removeNote={PAYMENT_REMOVE_NOTE}
      onClose={onClose}
    />
  );
}
