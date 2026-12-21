import { ApiClientError } from '@pos/api-client';
import type { CustomerDetail } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { fullName } from './format';
import { useDeleteCustomer, useUpdateCustomer } from './use-customer-writes';

export function InactiveBanner() {
  const colors = useColors();
  return (
    <View style={[styles.banner, { backgroundColor: colors.warning }]}>
      <Text style={[styles.text, { color: colors.warningText }]}>
        <Text style={styles.strong}>Cliente desactivado:</Text> no se le puede vender. Su historial y su saldo se
        conservan.
      </Text>
    </View>
  );
}

function withSales(name: string, message: string) {
  const count = /tiene (\d+) venta/.exec(message)?.[1];
  const sales = count === undefined ? 'ventas asociadas' : `${count} ${count === '1' ? 'venta asociada' : 'ventas asociadas'}`;
  return `${name} tiene ${sales}. Desactívalo en su lugar.`;
}

export function CustomerActions({ customer }: { customer: CustomerDetail }) {
  const colors = useColors();
  const name = fullName(customer);
  const status = useUpdateCustomer(customer.id);
  const remove = useDeleteCustomer(customer.id);
  const [step, setStep] = useState<'deactivate' | 'delete' | null>(null);
  const refused = remove.error instanceof ApiClientError && remove.error.status === 422 ? remove.error : null;

  function show(next: typeof step) {
    status.reset();
    remove.reset();
    setStep(next);
  }

  const close = () => {
    if (!status.isPending && !remove.isPending) show(null);
  };

  const setActive = (isActive: boolean) =>
    status.mutate(
      { isActive },
      {
        onSuccess: () => {
          show(null);
          announce(`Cliente ${isActive ? 'activado' : 'desactivado'} exitosamente`);
        },
      },
    );

  const confirmDelete = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        setStep(null);
        announce('Cliente eliminado exitosamente');
        if (router.canGoBack()) router.back();
        else router.replace('/customers');
      },
    });

  const failure = (error: Error | null) =>
    error && (
      <Text accessibilityRole="alert" style={[styles.text, { color: colors.destructive }]}>
        {failureOf(error)}
      </Text>
    );

  return (
    <View style={styles.actions}>
      {customer.isActive ? (
        <Button title="Desactivar cliente" variant="outline" onPress={() => show('deactivate')} />
      ) : (
        <>
          <Button title="Activar cliente" loading={status.isPending} onPress={() => setActive(true)} />
          {!step && failure(status.error)}
        </>
      )}
      <Button title="Eliminar cliente" variant="danger" onPress={() => show('delete')} />

      {step === 'deactivate' && (
        <Sheet title={`¿Desactivar a ${name}?`} onClose={close}>
          <Text style={[styles.text, { color: colors.textMuted }]}>
            No se le podrá vender mientras esté desactivado. Su historial y su saldo por cobrar se conservan, y puedes
            activarlo cuando quieras.
          </Text>
          {failure(status.error)}
          <Button title="Sí, desactivar" loading={status.isPending} onPress={() => setActive(false)} />
          <Button title="Cancelar" variant="outline" onPress={close} />
        </Sheet>
      )}

      {step === 'delete' && !refused && (
        <Sheet title="¿Eliminar cliente?" onClose={close}>
          <Text style={[styles.text, { color: colors.textMuted }]}>
            ¿Estás seguro de eliminar a {name}? Esta acción no se puede deshacer.
          </Text>
          {failure(remove.error)}
          <Button title="Sí, eliminar" variant="destructive" loading={remove.isPending} onPress={confirmDelete} />
          <Button title="Cancelar" variant="outline" onPress={close} />
        </Sheet>
      )}

      {step === 'delete' && refused && (
        <Sheet title="No se puede eliminar" onClose={close}>
          <Text style={[styles.text, { color: colors.text }]}>{withSales(name, refused.message)}</Text>
          {failure(status.error)}
          {customer.isActive && (
            <Button
              title="Desactivar cliente"
              accessibilityLabel="Desactivar cliente, desde el aviso"
              loading={status.isPending}
              onPress={() => setActive(false)}
            />
          )}
          <Button title="Entendido" variant="outline" onPress={close} />
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.card, padding: 12 },
  strong: { fontWeight: '600' },
  actions: { gap: 12 },
  text: { fontSize: 14 },
});
