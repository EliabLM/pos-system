import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { radius, useColors } from '@/ui/theme';
import { bogotaTime, ResendRefused, useResendConfirmation } from './use-notices';

type Place = 'home' | 'profile';

const TITLES: Record<Place, string> = { home: 'Confirma tu correo', profile: 'Falta confirmar tu correo' };

const WAITING: Record<Place, (email: string) => string> = {
  home: (email) => `Para recibir el aviso de vencimientos, abre el enlace que te enviamos a ${email}.`,
  profile: (email) => `Te enviamos el enlace a ${email}. Hasta que lo abras no te llega el aviso.`,
};

const SENT_NOTICE: Record<Place, string> = {
  home: 'Enlace enviado.',
  profile: 'Enlace enviado. Revisa también spam.',
};

export function EmailReminder({ place, email, reopened = false }: { place: Place; email: string; reopened?: boolean }) {
  const colors = useColors();
  const resend = useResendConfirmation();
  const refused = resend.error instanceof ResendRefused && resend.error.status === 429 ? resend.error : null;
  const retryAt = refused?.retryAt ?? null;

  let title = TITLES[place];
  let body = WAITING[place](email);
  let canResend = true;
  if (reopened) {
    body = `Te enviamos una confirmación nueva a ${email}. Al abrirla vuelven los avisos.`;
    canResend = false;
  } else if (resend.isSuccess) {
    body = `Te enviamos un enlace nuevo a ${email}. Dura 7 días.`;
    canResend = false;
  } else if (refused && retryAt !== null) {
    const when = `Podrás pedir otro a las ${bogotaTime.format(retryAt).replace(/\.$/, '')}.`;
    if (place === 'profile') {
      title = 'Ya pediste varios enlaces';
      body = when;
    } else {
      body = `Ya pediste varios enlaces. ${when}`;
    }
    canResend = false;
  }

  const tint = colors.warningText;

  return (
    <View style={[styles.box, { backgroundColor: colors.warning }]}>
      <View style={styles.title}>
        <SymbolView name={{ ios: 'envelope', android: 'mail' }} tintColor={tint} size={16} />
        <Text accessibilityRole="header" style={[styles.titleText, { color: tint }]}>
          {title}
        </Text>
      </View>
      <Text style={[styles.body, { color: tint }]}>{body}</Text>
      {resend.isError && canResend && (
        <Text accessibilityRole="alert" style={[styles.body, { color: colors.destructive }]}>
          {failureOf(resend.error)}
        </Text>
      )}
      {canResend && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: resend.isPending, busy: resend.isPending }}
          disabled={resend.isPending}
          onPress={() => resend.mutate(undefined, { onSuccess: () => announce(SENT_NOTICE[place]) })}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: colors.card, borderColor: colors.border },
            (pressed || resend.isPending) && styles.dimmed,
          ]}>
          <Text style={[styles.buttonText, { color: colors.text }]}>{resend.isPending ? 'Enviando…' : 'Reenviar'}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.card, padding: 12, gap: 6 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  body: { fontSize: 14, lineHeight: 20 },
  button: { minHeight: 44, marginTop: 6, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, borderWidth: 1 },
  buttonText: { fontSize: 15, fontWeight: '500' },
  dimmed: { opacity: 0.7 },
});
