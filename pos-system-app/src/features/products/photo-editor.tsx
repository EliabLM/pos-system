import type { ProductDetail } from '@pos/dto-types';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { styles as form } from '@/features/sell/styles';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { shrinkPhoto } from './shrink-photo';
import { useChangePhoto } from './use-edit-product';

/** Compressed on the phone: lighter to upload with a bad signal, and the server resizes anyway. */
const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };

const NO_CAMERA_PERMISSION = 'POS Ágil no tiene permiso para usar la cámara. Actívalo en los ajustes del teléfono.';

/** «Cambiar foto»: the owner takes one or picks it from the gallery. */
export function PhotoEditor({ product }: { product: ProductDetail }) {
  const colors = useColors();
  const change = useChangePhoto(product.id);
  const [choosing, setChoosing] = useState(false);
  /** Making the photo smaller, before it is uploaded. */
  const [preparing, setPreparing] = useState(false);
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
      const photo = (await launch(OPTIONS)).assets?.[0];
      // Closed without choosing.
      if (!photo) return;
      setChoosing(false);
      await upload(photo);
    } catch {
      setProblem('No se pudo abrir la cámara o la galería');
    }
  }

  async function upload(photo: ImagePicker.ImagePickerAsset) {
    setPreparing(true);
    try {
      change.mutate(await shrinkPhoto(photo));
    } catch {
      setProblem('No se pudo preparar la foto. Intenta con otra');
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
