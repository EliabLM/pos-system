import type { ProductDetail } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { styles as form } from '@/features/sell/styles';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { pickPhoto, PhotoProblem, type PhotoSource } from './pick-photo';
import { useChangePhoto } from './use-edit-product';

export function PhotoEditor({ product }: { product: ProductDetail }) {
  const colors = useColors();
  const change = useChangePhoto(product.id);
  const [choosing, setChoosing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function pick(source: PhotoSource) {
    setProblem(null);
    change.reset();
    try {
      const uri = await pickPhoto(source, () => {
        setChoosing(false);
        setPreparing(true);
      });
      if (uri) change.mutate(uri);
    } catch (error) {
      setProblem(error instanceof PhotoProblem ? error.message : 'No se pudo preparar la foto. Intenta con otra');
    } finally {
      setPreparing(false);
    }
  }

  function close() {
    setChoosing(false);
    setProblem(null);
  }

  const busy = preparing || change.isPending;
  const failure = problem ?? (change.isError ? failureOf(change.error) : null);
  const retry = change.isError && isOutcomeUnknown(change.error) ? change.variables : null;

  return (
    <View style={styles.actions}>
      {failure && (
        <Text accessibilityRole="alert" style={[form.error, { color: colors.destructive }]}>
          {failure}
        </Text>
      )}
      {retry && <Button title="Reintentar" onPress={() => change.mutate(retry)} />}
      {choosing ? (
        <>
          <Button title="Tomar foto" onPress={() => void pick('camera')} />
          <Button title="Elegir de la galería" onPress={() => void pick('library')} />
          <Button title="Cancelar" variant="outline" onPress={close} />
        </>
      ) : (
        <Button
          title={busy ? 'Subiendo la foto…' : 'Cambiar foto'}
          variant="outline"
          loading={busy}
          onPress={() => setChoosing(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { gap: 8 },
});
