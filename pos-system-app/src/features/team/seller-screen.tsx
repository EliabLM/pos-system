import { ApiClientError } from '@pos/api-client';
import type { Seller } from '@pos/dto-types';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { ReadFailure } from '@/features/customers/read-failure';
import { announce } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { useCreateSeller, useDeleteSeller, useTeamSellers, useUpdateSeller } from './use-sellers';

const MAX_NAME = 255;
const REQUIRED = 'El nombre es requerido';

const isDuplicate = (error: Error | null) => error instanceof ApiClientError && error.status === 409;

function backToTeam() {
  if (router.canGoBack()) router.back();
  else router.replace('/team');
}

export function NewSellerScreen() {
  return (
    <OwnerOnly>
      <NewSeller />
    </OwnerOnly>
  );
}

function NewSeller() {
  const create = useCreateSeller();
  const [name, setName] = useState('');
  const [submitted, setSubmitted] = useState(false);

  function save() {
    setSubmitted(true);
    if (!name.trim()) return;
    create.mutate(name.trim(), {
      onSuccess: () => {
        announce('Vendedor creado exitosamente');
        backToTeam();
      },
    });
  }

  return (
    <SellerForm
      error={create.error}
      footer={<Button title="Crear vendedor" loading={create.isPending} onPress={save} />}>
      <NameField
        value={name}
        onChange={(next) => {
          create.reset();
          setName(next);
        }}
        editable={!create.isPending}
        problem={submitted && !name.trim() ? REQUIRED : isDuplicate(create.error) ? create.error?.message : undefined}
      />
    </SellerForm>
  );
}

export function SellerScreen() {
  return (
    <OwnerOnly>
      <SellerDetail />
    </OwnerOnly>
  );
}

function SellerDetail() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sellers = useTeamSellers();
  const seller = sellers.data?.find((item) => item.id === id);

  if (seller) return seller.hasAccount ? <AccountSeller seller={seller} /> : <EditSeller seller={seller} />;

  return (
    <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title: 'Vendedor' }} />
      {sellers.isPending && <ActivityIndicator color={colors.primary} />}
      {sellers.isError && <ReadFailure read={sellers} />}
      {sellers.isSuccess && <Text style={{ color: colors.textMuted }}>Vendedor no encontrado</Text>}
    </View>
  );
}

function AccountSeller({ seller }: { seller: Seller }) {
  const colors = useColors();
  return (
    <SellerForm title="Vendedor" linked error={null}>
      <View style={styles.banner}>
        <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.text} size={18} />
        <Text style={[styles.grow, { color: colors.text }]}>
          Este vendedor está vinculado a la cuenta de {seller.name}. Los vendedores vinculados a una cuenta se
          administran desde Usuarios.
        </Text>
      </View>
      <NameField value={seller.name} editable={false} />
    </SellerForm>
  );
}

function EditSeller({ seller }: { seller: Seller }) {
  const colors = useColors();
  const update = useUpdateSeller(seller.id);
  const remove = useDeleteSeller(seller.id);
  const [typed, setTyped] = useState<{ name: string; isActive: boolean } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { name, isActive } = typed ?? seller;
  const busy = update.isPending || remove.isPending;

  function change(changes: Partial<{ name: string; isActive: boolean }>) {
    update.reset();
    setTyped({ name, isActive, ...changes });
  }

  function save() {
    setSubmitted(true);
    if (!name.trim()) return;
    update.mutate(
      { name: name.trim(), isActive },
      {
        onSuccess: () => {
          announce(`Vendedor ${isActive ? 'actualizado' : 'desactivado'} exitosamente`);
          backToTeam();
        },
      },
    );
  }

  function confirmDelete() {
    remove.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false);
        announce('Vendedor eliminado exitosamente');
        backToTeam();
      },
    });
  }

  const close = () => {
    if (!remove.isPending) setConfirming(false);
  };

  return (
    <SellerForm
      title="Editar vendedor"
      error={update.error}
      footer={<Button title="Guardar cambios" loading={update.isPending} disabled={busy} onPress={save} />}>
      <NameField
        value={name}
        onChange={(next) => change({ name: next })}
        editable={!busy}
        problem={submitted && !name.trim() ? REQUIRED : isDuplicate(update.error) ? update.error?.message : undefined}
      />
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.grow}>
          <Text style={[styles.strong, { color: colors.text }]}>Activo</Text>
          <Text style={[styles.small, { color: colors.textMuted }]}>Aparece al registrar ventas</Text>
        </View>
        <Switch
          accessibilityRole="switch"
          accessibilityLabel="Activo"
          value={isActive}
          disabled={busy}
          onValueChange={(next) => change({ isActive: next })}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor="#ffffff"
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Eliminar vendedor"
        disabled={busy}
        onPress={() => {
          remove.reset();
          setConfirming(true);
        }}
        style={[styles.delete, { borderColor: colors.destructive }]}>
        <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={colors.destructive} size={18} />
        <Text style={[styles.strong, { color: colors.destructive }]}>Eliminar vendedor</Text>
      </Pressable>

      {confirming && (
        <Sheet title="¿Eliminar vendedor?" onClose={close}>
          <Text style={{ color: colors.text }}>
            ¿Estás seguro de eliminar a {seller.name}? Dejará de aparecer en la lista y al vender; sus ventas
            anteriores lo conservan.
          </Text>
          {remove.error && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(remove.error)}
            </Text>
          )}
          <Button title="Sí, eliminar" variant="destructive" loading={remove.isPending} onPress={confirmDelete} />
          <Button title="Cancelar" variant="outline" onPress={close} />
        </Sheet>
      )}
    </SellerForm>
  );
}

function SellerForm({
  title,
  linked = false,
  error,
  footer,
  children,
}: {
  title?: string;
  linked?: boolean;
  error: Error | null;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      {title && <Stack.Screen options={{ title }} />}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!linked && (
            <Text style={[styles.small, { color: colors.textMuted }]}>
              El vendedor es solo un nombre: no tiene cuenta ni entra a POS.
            </Text>
          )}
          {error && !isDuplicate(error) && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(error)}
            </Text>
          )}
          {children}
        </ScrollView>
        {footer && (
          <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
            <View style={styles.column}>{footer}</View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function NameField({
  value,
  editable,
  problem,
  onChange,
}: {
  value: string;
  editable: boolean;
  problem?: string | undefined;
  onChange?: (value: string) => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>
        Nombre<Text style={{ color: colors.destructive }}> *</Text>
      </Text>
      <TextInput
        accessibilityLabel="Nombre"
        placeholder="Nombre del vendedor"
        placeholderTextColor={colors.textMuted}
        maxLength={MAX_NAME}
        editable={editable}
        value={value}
        onChangeText={onChange}
        style={[
          styles.input,
          { borderColor: problem ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text },
        ]}
      />
      {problem && (
        <Text accessibilityRole="alert" style={[styles.small, { color: colors.destructive }]}>
          {problem}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  grow: { flex: 1 },
  banner: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  small: { fontSize: 13 },
  strong: { fontSize: 15, fontWeight: '500' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 14 },
  delete: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
  },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
});
