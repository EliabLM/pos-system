import type { Invitation } from '@pos/dto-types';
import { router, Stack } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { Notice } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { copyLink, shareLink, shortLink } from './invitation-link';
import { useCreateInvitation } from './use-invitations';
import { useAssignableStores } from './use-members';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function InviteScreen() {
  return (
    <OwnerOnly>
      <Invite />
    </OwnerOnly>
  );
}

function Invite() {
  const colors = useColors();
  const stores = useAssignableStores();
  const create = useCreateInvitation();
  const [storeId, setStoreId] = useState('');
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);
  const email = typed.trim().toLowerCase();
  const problems = {
    store: storeId ? undefined : 'Selecciona una tienda válida',
    email: EMAIL.test(email) ? undefined : 'Email inválido',
  };
  const shown: Partial<typeof problems> = checked ? problems : {};

  function again() {
    create.reset();
    setStoreId('');
    setTyped('');
    setChecked(false);
  }

  if (create.data) return <Created invitation={create.data} onAgain={again} />;

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ headerLeft: undefined }} />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.intro, { color: colors.textMuted }]}>
            Elige la tienda y escribe el correo del administrador. Te daremos un enlace para que se lo envíes; vence en 7
            días.
          </Text>
          {create.error && (
            <View style={[styles.failure, { borderColor: colors.destructive, backgroundColor: colors.card }]}>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(create.error)}
              </Text>
            </View>
          )}

          <View style={styles.field}>
            <SelectField
              label="Tienda del administrador"
              placeholder="Seleccionar tienda"
              required
              invalid={!!shown.store}
              disabled={create.isPending}
              options={(stores.data ?? []).map((store) => ({ value: store.id, label: store.name }))}
              value={storeId}
              onChange={(value) => {
                create.reset();
                setStoreId(value);
              }}
            />
            {shown.store && <Text style={[styles.hint, { color: colors.destructive }]}>{shown.store}</Text>}
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              El administrador operará la caja de esta tienda. Podrás cambiarla después desde Usuarios.
            </Text>
            {stores.isError && (
              <View style={styles.field}>
                <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                  {failureOf(stores.error)}
                </Text>
                <Button
                  title="Reintentar las tiendas"
                  variant="outline"
                  loading={stores.isFetching}
                  onPress={() => void stores.refetch()}
                />
              </View>
            )}
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>
              Correo del administrador<Text style={{ color: colors.destructive }}> *</Text>
            </Text>
            <View
              style={[
                styles.box,
                { borderColor: shown.email ? colors.destructive : colors.border, backgroundColor: colors.card },
              ]}>
              <TextInput
                accessibilityLabel="Correo del administrador"
                placeholder="administrador@ejemplo.com"
                placeholderTextColor={colors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!create.isPending}
                value={typed}
                onChangeText={(value) => {
                  create.reset();
                  setTyped(value);
                }}
                onBlur={() => {
                  if (email) setChecked(true);
                }}
                style={[styles.input, { color: colors.text }]}
              />
              <SymbolView name={{ ios: 'envelope', android: 'mail', web: 'mail' }} tintColor={colors.textMuted} size={18} />
            </View>
            {shown.email && <Text style={[styles.hint, { color: colors.destructive }]}>{shown.email}</Text>}
          </View>

          <View style={styles.note}>
            <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.textMuted} size={16} />
            <Text style={[styles.noteText, { color: colors.textMuted }]}>
              La persona acepta la invitación desde el enlace, en la web. Después entra por la web o por la app.
            </Text>
          </View>
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>
            <Button
              title={create.isPending ? 'Creando…' : 'Crear invitación'}
              loading={create.isPending}
              disabled={!!(problems.store || problems.email)}
              onPress={() => create.mutate({ email, storeId })}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/team');
}

function Done() {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Listo" onPress={leave} style={styles.done}>
      <Text style={[styles.doneText, { color: colors.successText }]}>Listo</Text>
    </Pressable>
  );
}

function Created({ invitation, onAgain }: { invitation: Invitation; onAgain: () => void }) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ headerLeft: () => <Done />, headerBackVisible: false }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.check, { backgroundColor: colors.accentSoft }]}>
          <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} tintColor={colors.successText} size={28} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Invitación creada
        </Text>
        <Text style={[styles.summary, { color: colors.textMuted }]}>
          Envía este enlace a <Text style={[styles.strong, { color: colors.text }]}>{invitation.email}</Text>. Debe entrar o
          crear su cuenta con ese correo.{invitation.store ? ` Trabajará en ${invitation.store.name}.` : ''}
        </Text>
        <View style={[styles.link, { borderColor: colors.border }]}>
          <SymbolView name={{ ios: 'link', android: 'link', web: 'link' }} tintColor={colors.text} size={16} />
          <Text numberOfLines={1} style={[styles.linkText, { color: colors.text }]}>
            {shortLink(invitation.url)}
          </Text>
        </View>
        <View style={styles.actions}>
          <Action
            title="Copiar"
            icon={{ ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }}
            onPress={() => void copyLink(invitation.url)}
          />
          <Action
            title="Compartir"
            icon={{ ios: 'square.and.arrow.up', android: 'share', web: 'share' }}
            primary
            onPress={() => void shareLink(invitation.url)}
          />
        </View>
        <Button title="Invitar a otro" variant="outline" onPress={onAgain} />
      </ScrollView>
      <Notice />
    </SafeAreaView>
  );
}

function Action({
  title,
  icon,
  primary = false,
  onPress,
}: {
  title: string;
  icon: SymbolViewProps['name'];
  primary?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const color = primary ? colors.primaryText : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={[
        styles.action,
        {
          borderColor: primary ? colors.primary : colors.border,
          backgroundColor: primary ? colors.primary : colors.card,
        },
      ]}>
      <SymbolView name={icon} tintColor={color} size={18} />
      <Text style={[styles.actionText, { color }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 480, alignSelf: 'center' },
  intro: { fontSize: 14, lineHeight: 20 },
  failure: { borderWidth: 1, borderRadius: radius.control, padding: 14 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  hint: { fontSize: 13 },
  box: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.control,
    paddingRight: 12,
  },
  input: { flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: 12, fontSize: 16 },
  note: { flexDirection: 'row', gap: 8, paddingHorizontal: 12 },
  noteText: { flex: 1, fontSize: 13, lineHeight: 18 },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
  done: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  doneText: { fontSize: 16 },
  check: { width: 56, height: 56, borderRadius: 28, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  summary: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  strong: { fontWeight: '600' },
  link: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12 },
  linkText: { flex: 1, fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: {
    flexGrow: 1,
    flexBasis: 120,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
  },
  actionText: { fontSize: 15, fontWeight: '600' },
});
