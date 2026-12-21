import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { announce } from '@/features/expenses/notice';
import { reread } from '@/features/session/app-session';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import {
  checkCustomer,
  customerBody,
  customerValues,
  DOCUMENT_TYPES,
  type CustomerErrors,
  type CustomerField,
  type CustomerValues,
} from './customer-form';
import { useCustomer } from './use-customer';
import { useCreateCustomer, useUpdateCustomer } from './use-customer-writes';

export function NewCustomerScreen() {
  const create = useCreateCustomer();
  const [values, setValues] = useState(customerValues());
  useLeaveWarning(create.inDoubt);

  return (
    <CustomerForm
      values={values}
      setValues={setValues}
      title="Crear cliente"
      error={create.error}
      isPending={create.isPending}
      locked={create.locked}
      onEdit={create.reset}
      doubt={
        create.inDoubt && (
          <InDoubt
            write={create}
            review="Clientes"
            reread={() => reread(['customers'])}
            onRetry={() => create.retry({ onSuccess: (customer) => opened(customer.id) })}
            onDiscarded={() => undefined}
          />
        )
      }
      onSave={() => create.mutate(customerBody(values), { onSuccess: (customer) => opened(customer.id) })}
    />
  );
}

function opened(id: string) {
  announce('Cliente creado exitosamente');
  router.replace({ pathname: '/customers/[id]', params: { id } });
}

export function EditCustomerScreen() {
  return (
    <OwnerOnly>
      <EditCustomer />
    </OwnerOnly>
  );
}

function EditCustomer() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const customer = useCustomer(id);
  const update = useUpdateCustomer(id);
  const [typed, setTyped] = useState<CustomerValues | null>(null);

  if (!customer.data) {
    return (
      <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
        {customer.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(customer.error)}
            </Text>
            <Button title="Reintentar" loading={customer.isFetching} onPress={() => void customer.refetch()} />
          </>
        )}
      </View>
    );
  }

  const values = typed ?? customerValues(customer.data);
  const save = () =>
    update.mutate(customerBody(values), {
      onSuccess: () => {
        announce('Cliente actualizado exitosamente');
        if (router.canGoBack()) router.back();
        else router.replace({ pathname: '/customers/[id]', params: { id } });
      },
    });

  return (
    <CustomerForm
      values={values}
      setValues={setTyped}
      title="Guardar cambios"
      error={update.error}
      isPending={update.isPending}
      locked={update.isPending}
      onEdit={update.reset}
      onSave={save}
    />
  );
}

function duplicateOf(error: Error | null): CustomerErrors {
  if (error?.message.endsWith('con ese documento')) return { document: error.message };
  return error?.message.endsWith('con ese email') ? { email: error.message } : {};
}

function CustomerForm({
  values,
  setValues,
  title,
  error,
  isPending,
  locked,
  doubt,
  onEdit,
  onSave,
}: {
  values: CustomerValues;
  setValues: (values: CustomerValues) => void;
  title: string;
  error: Error | null;
  isPending: boolean;
  locked: boolean;
  doubt?: React.ReactNode;
  onEdit: () => void;
  onSave: () => void;
}) {
  const colors = useColors();
  const scroll = useRef<ScrollViewInstance>(null);
  const [submitted, setSubmitted] = useState(false);
  const duplicate = duplicateOf(error);
  const errors = { ...(submitted ? checkCustomer(values) : {}), ...duplicate };
  const invalid = Object.keys(errors).length > 0;

  function set(field: CustomerField) {
    return (value: string) => {
      if (locked) return;
      onEdit();
      setValues({ ...values, [field]: value });
    };
  }

  function save() {
    setSubmitted(true);
    scroll.current?.scrollTo({ y: 0 });
    if (Object.keys(checkCustomer(values)).length === 0) onSave();
  }

  const input = (field: CustomerField, label: string, props: TextInputProps & { required?: boolean } = {}) => {
    const { required, ...rest } = props;
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>
          {label}
          {required && <Text style={{ color: colors.destructive }}> *</Text>}
        </Text>
        <TextInput
          accessibilityLabel={label}
          editable={!locked}
          value={values[field]}
          onChangeText={set(field)}
          placeholderTextColor={colors.textMuted}
          style={[
            styles.input,
            {
              borderColor: errors[field] ? colors.destructive : colors.border,
              backgroundColor: colors.card,
              color: colors.text,
            },
          ]}
          {...rest}
        />
        {errors[field] && <Text style={[styles.hint, { color: colors.destructive }]}>{errors[field]}</Text>}
      </View>
    );
  };

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {error && !doubt && Object.keys(duplicate).length === 0 && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(error)}
            </Text>
          )}
          {doubt}
          {invalid && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              Revisa los campos marcados.
            </Text>
          )}
          <View style={styles.pair}>
            <View style={styles.half}>{input('firstName', 'Nombre', { required: true, placeholder: 'Juan' })}</View>
            <View style={styles.half}>{input('lastName', 'Apellido', { required: true, placeholder: 'Pérez' })}</View>
          </View>
          {input('email', 'Email', {
            placeholder: 'juan.perez@ejemplo.com',
            keyboardType: 'email-address',
            autoCapitalize: 'none',
            autoCorrect: false,
          })}
          {input('phone', 'Teléfono', { placeholder: '+57 300 123 4567', keyboardType: 'phone-pad' })}
          <SelectField
            label="Tipo de documento"
            placeholder="Selecciona un tipo"
            options={DOCUMENT_TYPES}
            value={values.documentType}
            disabled={locked}
            onChange={set('documentType')}
          />
          {input('document', 'Número de documento', { placeholder: '123456789', autoCapitalize: 'none' })}
          {input('address', 'Dirección', { placeholder: 'Calle 123 #45-67' })}
          <View style={styles.pair}>
            <View style={styles.half}>{input('city', 'Ciudad', { placeholder: 'Bogotá' })}</View>
            <View style={styles.half}>{input('department', 'Departamento', { placeholder: 'Cundinamarca' })}</View>
          </View>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            Los clientes nuevos quedan activos. Desactívalo desde su detalle.
          </Text>
        </ScrollView>
        {!doubt && (
          <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
            <View style={styles.column}>
              <Button title={isPending ? 'Guardando...' : title} loading={isPending} onPress={save} />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  pair: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  half: { flex: 1, minWidth: 0 },
  hint: { fontSize: 13 },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
});
