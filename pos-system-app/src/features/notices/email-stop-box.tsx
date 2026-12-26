import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { radius, useColors } from '@/ui/theme';
import { bogotaTime, ResendRefused, useResendConfirmation } from './use-notices';

type Reason = 'BOUNCE' | 'COMPLAINT' | 'SUPPRESSED';

const BOUNCED = {
  title: 'Tu correo rebota',
  body: (email: string) => `Los correos a ${email} no llegan, así que dejamos de enviarte avisos. Revisa que la dirección exista.`,
};

const COPY: Record<Reason, { title: string; body: (email: string) => string }> = {
  BOUNCE: BOUNCED,
  SUPPRESSED: BOUNCED,
  COMPLAINT: {
    title: 'Marcaste un aviso como spam',
    body: () => 'Por eso dejamos de escribirte. Si fue sin querer, toca «Intentar otra vez».',
  },
};

export function EmailStopBox({ reason, email, onReopened }: { reason: Reason; email: string; onReopened: () => void }) {
  const colors = useColors();
  const retry = useResendConfirmation();
  const refused = retry.error instanceof ResendRefused && retry.error.status === 429 ? retry.error : null;
  const retryAt = refused?.retryAt ?? null;
  const { title, body } = COPY[reason];

  return (
    <View style={[styles.box, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
      <View style={styles.title}>
        <SymbolView name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tintColor={colors.destructive} size={16} />
        <Text accessibilityRole="header" style={[styles.titleText, { color: colors.text }]}>
          {title}
        </Text>
      </View>
      <Text style={[styles.body, { color: colors.text }]}>{body(email)}</Text>
      {retryAt !== null ? (
        <Text accessibilityRole="alert" style={[styles.body, { color: colors.text }]}>
          {`Ya pediste varios enlaces. Podrás pedir otro a las ${bogotaTime.format(retryAt).replace(/\.$/, '')}.`}
        </Text>
      ) : (
        <>
          {retry.isError && (
            <Text accessibilityRole="alert" style={[styles.body, { color: colors.destructive }]}>
              {failureOf(retry.error)}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: retry.isPending, busy: retry.isPending }}
            disabled={retry.isPending}
            onPress={() =>
              retry.mutate(undefined, {
                onSuccess: () => {
                  onReopened();
                  announce('Confirmación enviada.');
                },
              })
            }
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: colors.card, borderColor: colors.border },
              (pressed || retry.isPending) && styles.dimmed,
            ]}>
            <Text style={[styles.buttonText, { color: colors.text }]}>{retry.isPending ? 'Enviando…' : 'Intentar otra vez'}</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.card, borderWidth: 1, padding: 12, gap: 6 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  body: { fontSize: 14, lineHeight: 20 },
  button: { minHeight: 44, marginTop: 6, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, borderWidth: 1 },
  buttonText: { fontSize: 15, fontWeight: '500' },
  dimmed: { opacity: 0.7 },
});
