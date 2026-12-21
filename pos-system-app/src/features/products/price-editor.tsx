import type { ProductDetail } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { styles as form } from '@/features/sell/styles';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { BelowCostWarning } from './below-cost';
import { lossWhenTyped } from './below-cost-form';
import { price } from './format';
import { useChangePrice } from './use-edit-product';

export function PriceEditor({ product, startOpen = false }: { product: ProductDetail; startOpen?: boolean }) {
  const colors = useColors();
  const change = useChangePrice(product.id);
  const [text, setText] = useState<string | null>(startOpen ? String(product.salePrice).replace('.', ',') : null);
  const [invalid, setInvalid] = useState(false);

  if (text === null) {
    return <Button title="Editar" variant="outline" onPress={() => setText(String(product.salePrice).replace('.', ','))} />;
  }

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

  const typedPrice = parseAmount(text);
  const cost = product.costPrice;
  const loss = lossWhenTyped(cost ?? null, typedPrice);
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
      {cost !== undefined && cost > 0 && (
        <Text style={[styles.cost, { color: colors.textMuted }]}>{`Costo promedio ${price.format(cost)}`}</Text>
      )}
      {loss !== null && <BelowCostWarning loss={loss} />}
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

const styles = StyleSheet.create({ cost: { fontSize: 13 } });
