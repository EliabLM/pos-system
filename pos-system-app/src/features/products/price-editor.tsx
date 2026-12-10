import type { ProductDetail } from '@pos/dto-types';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { styles as form } from '@/features/sell/styles';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { useChangePrice } from './use-edit-product';

/** «Editar»: the owner types a new sale price. */
export function PriceEditor({ product }: { product: ProductDetail }) {
  const colors = useColors();
  const change = useChangePrice(product.id);
  /** `null` while nothing is being edited. */
  const [text, setText] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  if (text === null) {
    // The comma is the decimal mark of what `parseAmount` reads.
    return <Button title="Editar" variant="outline" onPress={() => setText(String(product.salePrice).replace('.', ','))} />;
  }

  /** Another price is another attempt: what happened to the last one no longer applies. */
  function edit(typed: string | null) {
    if (change.isPending) return;
    setText(typed);
    setInvalid(false);
    change.reset();
  }

  function save() {
    const salePrice = parseAmount(text ?? '');
    if (!salePrice) return setInvalid(true);
    change.mutate(salePrice, { onSuccess: () => setText(null) });
  }

  const failure = invalid ? 'Escribe un precio mayor que cero' : change.isError ? failureOf(change.error) : null;
  const retry = change.isError && isOutcomeUnknown(change.error);

  return (
    <Card>
      <View style={form.field}>
        <Text style={[form.label, { color: colors.text }]}>Nuevo precio de venta</Text>
        <TextInput
          accessibilityLabel="Nuevo precio de venta"
          keyboardType="decimal-pad"
          autoFocus
          editable={!change.isPending}
          value={text}
          onChangeText={edit}
          style={[form.input, { borderColor: colors.border, color: colors.text }]}
        />
      </View>
      {failure && (
        <Text accessibilityRole="alert" style={[form.error, { color: colors.destructive }]}>
          {failure}
        </Text>
      )}
      <Button title={retry ? 'Reintentar' : 'Guardar'} loading={change.isPending} onPress={save} />
      <Button title="Cancelar" variant="outline" onPress={() => edit(null)} />
    </Card>
  );
}
