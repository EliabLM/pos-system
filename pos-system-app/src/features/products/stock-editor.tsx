import type { ProductDetail } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { styles as form } from '@/features/sell/styles';
import { queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { useRecordStock, type StockWrite } from './use-record-stock';

const COPY = {
  entry: { label: 'Unidades que entran', save: 'Guardar entrada', min: 1, invalid: 'Escribe un número entero mayor que cero' },
  adjustment: { label: 'Cantidad contada', save: 'Guardar ajuste', min: 0, invalid: 'Escribe un número entero, desde 0' },
} as const;

/** «Entrada» and «Ajuste»: the owner corrects the stock from the product. */
export function StockEditor({ product }: { product: ProductDetail }) {
  const colors = useColors();
  // One per kind, and here rather than in the form: closing it must not lose the
  // key of a write that may have been saved.
  const entry = useRecordStock(product.id, 'entry');
  const adjustment = useRecordStock(product.id, 'adjustment');
  /** `null` while nothing is being written. */
  const [open, setOpen] = useState<StockWrite | null>(null);
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);

  function show(write: StockWrite | null) {
    setOpen(write);
    setQuantity('');
    setReason('');
    setInvalid(false);
    entry.reset();
    adjustment.reset();
  }

  if (!open) {
    return (
      <View style={styles.actions}>
        <View style={styles.action}>
          <Button title="Entrada" variant="outline" onPress={() => show('entry')} />
        </View>
        <View style={styles.action}>
          <Button title="Ajuste" variant="outline" onPress={() => show('adjustment')} />
        </View>
      </View>
    );
  }

  const record = open === 'entry' ? entry : adjustment;
  const copy = COPY[open];

  /** Gives up on a write in doubt: the stock is read again, and says whether it was saved. */
  function discard() {
    show(null);
    void queryClient.invalidateQueries({ queryKey: ['product', product.id] });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
  }

  /** Other figures are another attempt: what happened to the last one no longer applies. */
  function edit(set: (text: string) => void, text: string) {
    set(text);
    setInvalid(false);
    record.reset();
  }

  function save() {
    const units = Number(quantity);
    if (!/^\d+$/.test(quantity.trim()) || units < copy.min) return setInvalid(true);
    record.mutate({ quantity: units, reason: reason.trim() }, { onSuccess: () => show(null) });
  }

  const failure = invalid ? copy.invalid : record.isError ? failureOf(record.error) : null;
  // Nobody knows whether it was saved. Other figures, or another note, would go
  // with another key and could save it twice: only retry or give up.
  const inDoubt = record.isError && isOutcomeUnknown(record.error);
  const locked = record.isPending || inDoubt;

  return (
    <Card>
      <Text style={{ color: colors.textMuted }}>
        {open === 'entry'
          ? 'Suma al stock mercancía que llegó sin una compra.'
          : `El stock queda en la cantidad que contaste. Ahora dice ${product.currentStock}.`}
      </Text>
      <View style={form.field}>
        <Text style={[form.label, { color: colors.text }]}>{copy.label}</Text>
        <TextInput
          accessibilityLabel={copy.label}
          keyboardType="number-pad"
          autoFocus
          editable={!locked}
          value={quantity}
          onChangeText={(text) => edit(setQuantity, text)}
          style={[form.input, { borderColor: colors.border, color: colors.text }]}
        />
      </View>
      <View style={form.field}>
        <Text style={[form.label, { color: colors.text }]}>Nota (opcional)</Text>
        <TextInput
          accessibilityLabel="Nota (opcional)"
          maxLength={255}
          editable={!locked}
          value={reason}
          onChangeText={(text) => edit(setReason, text)}
          style={[form.input, { borderColor: colors.border, color: colors.text }]}
        />
      </View>
      {failure && (
        <Text accessibilityRole="alert" style={[form.error, { color: colors.destructive }]}>
          {failure}
        </Text>
      )}
      {inDoubt && (
        <Text style={{ color: colors.textMuted }}>
          No sabemos si se guardó. Reintenta, o descártalo y revisa el stock antes de registrarlo otra vez.
        </Text>
      )}
      <Button title={inDoubt ? 'Reintentar' : copy.save} loading={record.isPending} onPress={save} />
      {!record.isPending &&
        (inDoubt ? (
          <Button title="Descartar" variant="outline" onPress={discard} />
        ) : (
          <Button title="Cancelar" variant="outline" onPress={() => show(null)} />
        ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
});
