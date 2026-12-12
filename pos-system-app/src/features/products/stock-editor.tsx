import type { ProductDetail } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { styles as form } from '@/features/sell/styles';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { rereadStock, useRecordStock, type StockWrite } from './use-record-stock';

const COPY = {
  entry: { label: 'Unidades que entran', save: 'Guardar entrada', min: 1, invalid: 'Escribe un número entero mayor que cero' },
  adjustment: { label: 'Cantidad contada', save: 'Guardar ajuste', min: 0, invalid: 'Escribe un número entero, desde 0' },
} as const;

export function StockEditor({ product }: { product: ProductDetail }) {
  const colors = useColors();
  const entry = useRecordStock(product.id, 'entry');
  const adjustment = useRecordStock(product.id, 'adjustment');
  useLeaveWarning(entry.locked || adjustment.locked);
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
          editable={!record.locked}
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
          editable={!record.locked}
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
      {record.inDoubt ? (
        <InDoubt
          write={record}
          review="el stock"
          reread={() => rereadStock(product.id)}
          onRetry={() => record.retry({ onSuccess: () => show(null) })}
          onDiscarded={() => show(null)}
        />
      ) : (
        <>
          <Button title={copy.save} loading={record.isPending} onPress={save} />
          {!record.isPending && <Button title="Cancelar" variant="outline" onPress={() => show(null)} />}
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
});
