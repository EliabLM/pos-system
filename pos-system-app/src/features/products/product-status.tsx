import { ApiClientError } from '@pos/api-client';
import type { ProductDetail } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { Sheet } from './sheet';
import { useDeleteProduct, useSetActive } from './use-product-status';

export function InactiveBanner() {
  const colors = useColors();
  return (
    <View style={[styles.banner, { backgroundColor: colors.warning }]}>
      <Text style={[styles.bannerText, { color: colors.warningText }]}>
        <Text style={styles.strong}>Producto desactivado.</Text> No sale al vender ni en la búsqueda de la venta. Sus
        ventas y su stock se conservan.
      </Text>
    </View>
  );
}

type Step = 'deactivate' | 'delete' | null;

export function ProductStatusActions({ product }: { product: ProductDetail }) {
  const colors = useColors();
  const status = useSetActive(product.id);
  const remove = useDeleteProduct(product.id);
  const [step, setStep] = useState<Step>(null);
  const refused = remove.error instanceof ApiClientError && remove.error.status === 409 ? remove.error : null;

  function show(next: Step) {
    status.reset();
    remove.reset();
    setStep(next);
  }

  const close = () => {
    if (!status.isPending && !remove.isPending) show(null);
  };

  const setActive = (isActive: boolean) => status.mutate(isActive, { onSuccess: () => show(null) });

  const confirmDelete = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        setStep(null);
        announce('Producto eliminado exitosamente');
        if (router.canGoBack()) router.back();
        else router.replace('/products');
      },
    });

  const statusFailure = status.error && (
    <Text accessibilityRole="alert" style={[styles.text, { color: colors.destructive }]}>
      {failureOf(status.error)}
    </Text>
  );

  return (
    <View style={styles.actions}>
      {product.isActive ? (
        <View style={styles.group}>
          <Button title="Desactivar producto" variant="outline" onPress={() => show('deactivate')} />
          <Text style={[styles.text, { color: colors.textMuted }]}>
            Deja de salir al vender. Puedes reactivarlo cuando quieras.
          </Text>
        </View>
      ) : (
        <>
          <Button title="Reactivar producto" loading={status.isPending} onPress={() => setActive(true)} />
          {!step && statusFailure}
        </>
      )}
      <Button title="Eliminar producto" variant="danger" onPress={() => show('delete')} />

      {step === 'deactivate' && (
        <Sheet title={`¿Desactivar ${product.name}?`} onClose={close}>
          <Text style={[styles.text, { color: colors.textMuted }]}>
            Deja de salir al vender. Su historial y su stock se conservan, y puedes reactivarlo cuando quieras.
          </Text>
          {statusFailure}
          <Button title="Sí, desactivar" loading={status.isPending} onPress={() => setActive(false)} />
          <Button title="Cancelar" variant="outline" onPress={close} />
        </Sheet>
      )}

      {step === 'delete' && !refused && (
        <Sheet title="Eliminar producto" onClose={close}>
          <Text style={[styles.text, { color: colors.textMuted }]}>{`¿Estás seguro de eliminar "${product.name}"?`}</Text>
          {remove.error && (
            <Text accessibilityRole="alert" style={[styles.text, { color: colors.destructive }]}>
              {failureOf(remove.error)}
            </Text>
          )}
          <Button title="Sí, eliminar" variant="destructive" loading={remove.isPending} onPress={confirmDelete} />
          <Button title="Cancelar" variant="outline" onPress={close} />
        </Sheet>
      )}

      {step === 'delete' && refused && (
        <Sheet title="No se puede eliminar el producto" onClose={close}>
          <Text style={[styles.text, { color: colors.text }]}>{refused.message}</Text>
          {statusFailure}
          {product.isActive && (
            <Button
              title="Desactivar producto"
              accessibilityLabel="Desactivar producto, desde el aviso"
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
  bannerText: { fontSize: 14 },
  strong: { fontWeight: '600' },
  actions: { gap: 12 },
  group: { gap: 6 },
  text: { fontSize: 14 },
});
