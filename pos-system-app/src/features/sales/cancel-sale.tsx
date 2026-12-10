import type { Sale } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useMe } from '@/features/session/app-session';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { money } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { useCancelSale } from './use-cancel-sale';

/**
 * Anular the sale, with its reason. Who may do it is the API's call: when it
 * says no, its reason is shown.
 */
export function CancelSale({ sale }: { sale: Sale }) {
  const colors = useColors();
  const { data: me } = useMe();
  const cancel = useCancelSale(sale.id);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  if (!open) return <Button title="Anular venta" variant="outline" onPress={() => setOpen(true)} />;

  /** Another reason is another attempt: what happened to the last one no longer applies. */
  function edit(text: string) {
    setReason(text);
    setInvalid(null);
    cancel.reset();
  }

  function submit() {
    if (!reason.trim()) return setInvalid('Escribe el motivo');
    setInvalid(null);
    cancel.mutate({ reason: reason.trim() });
  }

  function dismiss() {
    edit('');
    setOpen(false);
  }

  const failure = invalid ?? (cancel.isError ? failureOf(cancel.error) : null);
  const retry = !invalid && cancel.isError && isOutcomeUnknown(cancel.error);
  // Only the OWNER cancels a sale whose cash sits in a closed shift.
  const refund = me?.role === 'OWNER' ? sale.cashInClosedShifts : 0;

  return (
    <Card>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Anular venta
        </Text>
        <Text style={{ color: colors.textMuted }}>
          Se anula completa y los productos vuelven al inventario. No se puede deshacer.
        </Text>
        {refund > 0 && (
          <Text style={{ color: colors.text }}>{money.format(refund)} en efectivo salen como devolución de tu turno abierto.</Text>
        )}
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Motivo</Text>
        <TextInput
          accessibilityLabel="Motivo"
          placeholder="Por qué se anula"
          placeholderTextColor={colors.textMuted}
          maxLength={500}
          editable={!cancel.isPending}
          value={reason}
          onChangeText={edit}
          style={[styles.input, { borderColor: colors.border, color: colors.text }]}
        />
      </View>

      {failure && (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
          {failure}
        </Text>
      )}
      <Button title={retry ? 'Reintentar' : 'Confirmar anulación'} loading={cancel.isPending} onPress={submit} />
      {!cancel.isPending && <Button title="No anular" variant="outline" onPress={dismiss} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4 },
  title: { fontSize: 18, fontWeight: '600' },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: radius.control, minHeight: 44, paddingHorizontal: 12, fontSize: 16 },
  error: { fontSize: 14 },
});
