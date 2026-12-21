import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { pickPhoto, PhotoProblem, type PhotoSource } from './pick-photo';

interface PhotoFieldProps {
  photo: string | null;
  disabled: boolean;
  onChange: (uri: string | null) => void;
  onPreparing: (preparing: boolean) => void;
}

export function PhotoField({ photo, disabled, onChange, onPreparing }: PhotoFieldProps) {
  const colors = useColors();
  const [choosing, setChoosing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function prepare(value: boolean) {
    setPreparing(value);
    onPreparing(value);
  }

  async function pick(source: PhotoSource) {
    setProblem(null);
    try {
      const uri = await pickPhoto(source, () => {
        setChoosing(false);
        prepare(true);
      });
      if (uri) onChange(uri);
    } catch (error) {
      setProblem(error instanceof PhotoProblem ? error.message : 'No se pudo preparar la foto. Intenta con otra');
    } finally {
      prepare(false);
    }
  }

  const title = photo ? 'Cambiar foto' : 'Agregar foto';

  return (
    <View style={styles.field}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. Tomar foto o elegir de la galería`}
        accessibilityState={{ disabled: disabled || preparing }}
        disabled={disabled || preparing}
        onPress={() => setChoosing(true)}
        style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
        {photo ? (
          <Image accessibilityLabel="Foto escogida" source={{ uri: photo }} contentFit="cover" style={styles.thumbnail} />
        ) : (
          <View style={[styles.thumbnail, styles.placeholder, { backgroundColor: colors.page }]}>
            {preparing ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <SymbolView
                name={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }}
                tintColor={colors.textMuted}
                size={24}
              />
            )}
          </View>
        )}
        <View style={styles.texts}>
          <Text style={[styles.title, { color: colors.text }]}>{preparing ? 'Preparando la foto…' : title}</Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>Tomar foto o elegir de la galería</Text>
        </View>
      </Pressable>
      {problem && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {problem}
        </Text>
      )}
      {choosing ? (
        <>
          <Button title="Tomar foto" onPress={() => void pick('camera')} />
          <Button title="Elegir de la galería" onPress={() => void pick('library')} />
          <Button title="Cancelar" variant="outline" onPress={() => setChoosing(false)} />
        </>
      ) : (
        photo && <Button title="Quitar foto" variant="outline" disabled={disabled} onPress={() => onChange(null)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 12 },
  thumbnail: { width: 64, height: 64, borderRadius: radius.control },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '500' },
  hint: { fontSize: 13 },
});
