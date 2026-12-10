import type { ProductDetail } from '@pos/dto-types';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { styles as form } from '@/features/sell/styles';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { useChangePhoto } from './use-edit-product';

/** Compressed on the phone: lighter to upload with a bad signal, and the server resizes anyway. */
const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };

const NO_CAMERA_PERMISSION = 'POS Ágil no tiene permiso para usar la cámara. Actívalo en los ajustes del teléfono.';

/** «Cambiar foto»: the owner takes one or picks it from the gallery. */
export function PhotoEditor({ product }: { product: ProductDetail }) {
  const colors = useColors();
  const change = useChangePhoto(product.id);
  const [choosing, setChoosing] = useState(false);
  /** Why there is no photo to upload. */
  const [problem, setProblem] = useState<string | null>(null);

  /** The gallery needs no permission: the system's picker only hands over what is chosen. */
  async function pick(source: 'camera' | 'library') {
    setProblem(null);
    change.reset();
    try {
      if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        return setProblem(NO_CAMERA_PERMISSION);
      }
      const launch = source === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const uri = (await launch(OPTIONS)).assets?.[0]?.uri;
      // Closed without choosing.
      if (!uri) return;
      setChoosing(false);
      change.mutate(uri);
    } catch {
      setProblem('No se pudo abrir la cámara o la galería');
    }
  }

  function close() {
    setChoosing(false);
    setProblem(null);
  }

  const failure = problem ?? (change.isError ? failureOf(change.error) : null);
  // Nobody knows if it was saved: the same photo can be sent again.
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
          title={change.isPending ? 'Subiendo la foto…' : 'Cambiar foto'}
          variant="outline"
          loading={change.isPending}
          onPress={() => setChoosing(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { gap: 8 },
});
