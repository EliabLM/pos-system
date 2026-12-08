import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { signIn } from '@/features/session/app-session';
import { Button } from '@/ui/button';
import { Card, Screen } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';

/** The same checks and messages as the sign-in form of the web. */
function validate(email: string, password: string): string | null {
  if (!email.trim()) return 'El correo electrónico es obligatorio';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Correo electrónico inválido';
  if (!password) return 'La contraseña es obligatoria';
  return null;
}

export default function LoginScreen() {
  const colors = useColors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);

  async function submit() {
    if (loading) return;
    const invalid = validate(email, password);
    setError(invalid);
    if (invalid) return;
    setLoading(true);
    const failed = await signIn(email, password);
    setError(failed);
    setLoading(false);
  }

  const input = [styles.input, { borderColor: colors.border, color: colors.text }];

  return (
    <Screen>
      <View style={styles.brand}>
        <View style={[styles.mark, { backgroundColor: colors.primary }]} />
        <Text style={[styles.brandName, { color: colors.text }]}>Sistema POS</Text>
      </View>

      <Card>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Bienvenido
          </Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            Inicia sesión con tu cuenta de la web
          </Text>
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Correo electrónico</Text>
          <TextInput
            accessibilityLabel="Correo electrónico"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            placeholder="nombre@ejemplo.com"
            placeholderTextColor={colors.textMuted}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordInput.current?.focus()}
            value={email}
            onChangeText={setEmail}
            style={input}
          />
        </View>

        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={[styles.label, { color: colors.text }]}>Contraseña</Text>
            <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setShowPassword(!showPassword)}>
              <Text style={[styles.toggle, { color: colors.textMuted }]}>
                {showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              </Text>
            </Pressable>
          </View>
          <TextInput
            ref={passwordInput}
            accessibilityLabel="Contraseña"
            autoCapitalize="none"
            autoComplete="current-password"
            autoCorrect={false}
            textContentType="password"
            secureTextEntry={!showPassword}
            returnKeyType="go"
            onSubmitEditing={submit}
            value={password}
            onChangeText={setPassword}
            style={input}
          />
        </View>

        {error && (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
            {error}
          </Text>
        )}

        <Button title={loading ? 'Cargando' : 'Iniciar sesión'} loading={loading} onPress={submit} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  mark: { width: 24, height: 24, borderRadius: 6 },
  brandName: { fontSize: 16, fontWeight: '500' },
  heading: { alignItems: 'center', gap: 4 },
  title: { fontSize: 20, fontWeight: '600' },
  subtitle: { fontSize: 14, textAlign: 'center' },
  field: { gap: 8 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 14, fontWeight: '500' },
  toggle: { fontSize: 13 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  error: { fontSize: 14 },
});
