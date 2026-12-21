import type { Member } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { announce } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { useKnownMe } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { ROLE_LABELS } from './format';
import {
  checkMember,
  memberChanges,
  memberValues,
  NO_STORE,
  passwordProblem,
  type MemberValues,
  type PasswordValues,
} from './member-form';
import { PartialSaveError, useAssignableStores, useMember, useRemoveMember, useSaveMember } from './use-members';

const ROLE_ACCESS = { OWNER: 'Acceso completo al negocio', ADMIN: 'Acceso limitado a operaciones de venta' };
const NO_PASSWORD: PasswordValues = { password: '', confirmPassword: '' };

export function MemberScreen() {
  return (
    <OwnerOnly>
      <LoadedMember />
    </OwnerOnly>
  );
}

function LoadedMember() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const member = useMember(id);

  if (!member.data) {
    return (
      <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
        {member.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(member.error)}
            </Text>
            <Button title="Reintentar" loading={member.isFetching} onPress={() => void member.refetch()} />
          </>
        )}
      </View>
    );
  }

  return (
    <MemberForm
      member={member.data}
      readFailure={member.isError ? failureOf(member.error) : null}
      reading={member.isFetching}
      onReread={() => void member.refetch()}
    />
  );
}

function leave(message: string) {
  announce(message);
  if (router.canGoBack()) router.back();
  else router.replace('/team');
}

function MemberForm({
  member,
  readFailure,
  reading,
  onReread,
}: {
  member: Member;
  readFailure: string | null;
  reading: boolean;
  onReread: () => void;
}) {
  const colors = useColors();
  const mine = useKnownMe()?.user.id === member.id;
  const admin = member.role === 'ADMIN';
  const otherOwner = !admin && !mine;
  const canChangeStatus = admin || (otherOwner && member.status !== 'ACTIVE');
  const stores = useAssignableStores();
  const save = useSaveMember(member);
  const scroll = useRef<ScrollViewInstance>(null);
  const [typed, setTyped] = useState<Partial<MemberValues>>({});
  const [passwords, setPasswords] = useState(NO_PASSWORD);
  const [visible, setVisible] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState<'deactivate' | 'delete' | null>(null);
  const values = { ...memberValues(member), ...typed };
  const rejected = passwordProblem(save.error);
  const errors = {
    ...(submitted ? checkMember(values, passwords) : {}),
    ...(rejected ? { password: rejected } : {}),
  };
  const saving = save.isPending;

  function edit(change: Partial<MemberValues>) {
    save.reset();
    setTyped((current) => ({ ...current, ...change }));
  }

  function editPassword(change: Partial<PasswordValues>) {
    save.reset();
    setPasswords((current) => ({ ...current, ...change }));
  }

  function submit() {
    setSubmitted(true);
    scroll.current?.scrollTo({ y: 0 });
    if (Object.keys(checkMember(values, passwords)).length > 0) return;
    const { password } = passwords;
    save.mutate(
      { password, changes: memberChanges(member, values) },
      {
        onSuccess: () =>
          leave(
            password
              ? 'Contraseña cambiada: se cerraron las sesiones y se desconectaron los asistentes del usuario'
              : 'Usuario actualizado exitosamente',
          ),
        onError: (error) => {
          if (error instanceof PartialSaveError) {
            setPasswords(NO_PASSWORD);
            setSubmitted(false);
          }
        },
      },
    );
  }

  const assigned = member.store;
  const options = [
    ...(admin ? [] : [{ value: NO_STORE, label: 'Ninguna' }]),
    ...(stores.data ?? []).map((store) => ({ value: store.id, label: store.name })),
  ];
  if (assigned && !options.some((option) => option.value === assigned.id)) {
    options.push({ value: assigned.id, label: assigned.name });
  }

  const input = (
    label: string,
    value: string,
    error: string | undefined,
    props: TextInputProps & { required?: boolean; adornment?: React.ReactNode },
  ) => {
    const { required, adornment, ...rest } = props;
    const locked = rest.editable === false;
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>
          {label}
          {required && <Text style={{ color: colors.destructive }}> *</Text>}
        </Text>
        <View
          style={[
            styles.box,
            { borderColor: error ? colors.destructive : colors.border, backgroundColor: locked ? colors.page : colors.card },
          ]}>
          <TextInput
            accessibilityLabel={label}
            value={value}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text }]}
            {...rest}
          />
          {adornment}
        </View>
        {error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>}
      </View>
    );
  };

  const passwordInput = (field: keyof PasswordValues, label: string, placeholder: string, toggle: boolean) =>
    input(label, passwords[field], errors[field], {
      placeholder,
      editable: !saving,
      secureTextEntry: !visible,
      autoCapitalize: 'none',
      autoCorrect: false,
      autoComplete: 'new-password',
      onChangeText: (value) => editPassword({ [field]: value }),
      adornment: toggle && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          onPress={() => setVisible(!visible)}
          style={styles.toggle}>
          <SymbolView
            name={visible ? { ios: 'eye.slash', android: 'visibility_off' } : { ios: 'eye', android: 'visibility' }}
            tintColor={colors.textMuted}
            size={20}
          />
        </Pressable>
      ),
    });

  const section = (title: string) => (
    <Text accessibilityRole="header" style={[styles.section, { color: colors.textMuted }]}>
      {title}
    </Text>
  );

  const note = mine
    ? 'Es tu usuario: no puedes desactivarlo ni eliminarlo. Tu contraseña no se cambia desde Usuarios.'
    : otherOwner
      ? 'No puedes cambiar el rol, desactivar ni eliminar a otro propietario. Su contraseña no se cambia desde Usuarios.'
      : null;

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {readFailure && (
            <View style={styles.field}>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {readFailure}
              </Text>
              <Button title="Reintentar" variant="outline" loading={reading} onPress={onReread} />
            </View>
          )}
          {save.error && !rejected && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {save.error instanceof PartialSaveError ? save.error.message : failureOf(save.error)}
            </Text>
          )}
          {Object.keys(errors).length > 0 && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              Revisa los campos marcados.
            </Text>
          )}

          {section('Información personal')}
          {input('Nombre', values.name, errors.name, {
            required: true,
            editable: !saving,
            onChangeText: (name) => edit({ name }),
          })}
          {input('Email', member.email, undefined, { editable: false })}
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            El email no se puede editar en usuarios existentes.
          </Text>

          {admin && (
            <>
              {section('Credenciales de acceso')}
              {passwordInput('password', 'Nueva contraseña (opcional)', 'Nueva contraseña', true)}
              {passwordInput('confirmPassword', 'Confirmar nueva contraseña', 'Repite la contraseña', false)}
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                Mínimo 8 caracteres, con mayúscula, minúscula, número y símbolo. Al cambiarla se cierran las sesiones
                abiertas del usuario.
              </Text>
            </>
          )}

          {section('Rol y permisos')}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.cardText}>
              <Text style={[styles.strong, { color: colors.text }]}>{ROLE_LABELS[member.role]}</Text>
              <Text style={[styles.hint, { color: colors.textMuted }]}>{ROLE_ACCESS[member.role]}</Text>
            </View>
            <Text style={[styles.small, { color: colors.textMuted }]}>No se cambia</Text>
          </View>
          <SelectField
            label={admin ? 'Tienda' : 'Tienda (opcional)'}
            placeholder="Seleccionar tienda"
            options={options}
            value={values.storeId}
            disabled={saving}
            onChange={(storeId) => edit({ storeId })}
          />
          <Text style={[styles.hint, { color: colors.textMuted }]}>Asigna una tienda específica para este usuario.</Text>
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

          {canChangeStatus && (
            <>
              {section('Estado de la cuenta')}
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.cardText}>
                  <Text style={[styles.strong, { color: colors.text }]}>Usuario activo</Text>
                  <Text style={[styles.hint, { color: colors.textMuted }]}>
                    {values.active ? 'El usuario puede acceder al sistema' : 'El usuario no podrá iniciar sesión'}
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Usuario activo"
                  accessibilityRole="switch"
                  disabled={saving}
                  trackColor={{ true: colors.primary, false: colors.border }}
                  thumbColor="#ffffff"
                  value={values.active}
                  onValueChange={(active) => (active ? edit({ active }) : setConfirming('deactivate'))}
                />
              </View>
              {!values.active && (
                <View style={[styles.warning, { backgroundColor: colors.warning }]}>
                  <Text style={[styles.hint, { color: colors.warningText }]}>
                    Los usuarios inactivos no podrán iniciar sesión en el sistema hasta que se reactive su cuenta.
                  </Text>
                </View>
              )}
            </>
          )}

          {note && (
            <View style={[styles.warning, { backgroundColor: colors.track }]}>
              <Text style={[styles.hint, { color: colors.textMuted }]}>{note}</Text>
            </View>
          )}

          {admin && <Button title="Eliminar usuario" variant="danger" onPress={() => setConfirming('delete')} />}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>
            <Button title={saving ? 'Guardando...' : 'Actualizar usuario'} loading={saving} onPress={submit} />
          </View>
        </View>
      </KeyboardAvoidingView>

      {confirming === 'deactivate' && (
        <Sheet title="¿Desactivar usuario?" onClose={() => setConfirming(null)}>
          <Text style={[styles.hint, { color: colors.text }]}>
            ¿Estás seguro de desactivar a {member.name}? No podrá iniciar sesión hasta que lo actives.
          </Text>
          <Button
            title="Aceptar"
            onPress={() => {
              edit({ active: false });
              setConfirming(null);
            }}
          />
          <Button title="Cancelar" variant="outline" onPress={() => setConfirming(null)} />
        </Sheet>
      )}
      {confirming === 'delete' && <DeleteMember member={member} onClose={() => setConfirming(null)} />}
    </SafeAreaView>
  );
}

function DeleteMember({ member, onClose }: { member: Member; onClose: () => void }) {
  const colors = useColors();
  const remove = useRemoveMember(member.id);
  const close = () => {
    if (!remove.isPending) onClose();
  };

  return (
    <Sheet title="Eliminar usuario" onClose={close}>
      <Text style={[styles.hint, { color: colors.text }]}>
        ¿Estás seguro de eliminar a {member.name}? Esta acción se puede revertir.
      </Text>
      {remove.error && (
        <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>
          {failureOf(remove.error)}
        </Text>
      )}
      <Button
        title="Sí, eliminar"
        variant="destructive"
        loading={remove.isPending}
        onPress={() => remove.mutate(undefined, { onSuccess: () => leave('Usuario eliminado exitosamente') })}
      />
      <Button title="Cancelar" variant="outline" onPress={close} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 10, width: '100%', maxWidth: 480, alignSelf: 'center' },
  section: { fontSize: 13, fontWeight: '600', paddingHorizontal: 2, paddingTop: 8 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  box: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.control },
  input: { flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: 12, fontSize: 16 },
  toggle: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 14 },
  cardText: { flex: 1, gap: 2 },
  strong: { fontSize: 15, fontWeight: '600' },
  hint: { fontSize: 13 },
  small: { fontSize: 12 },
  warning: { borderRadius: radius.control, padding: 12 },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
});
