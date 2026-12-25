import type { Purchase } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { purchaseMoney } from './purchase-payments';
import { useDeleteOpeningBalance } from './use-opening-balance';

interface StillOwedActions {
  purchase: Purchase;
  pending: boolean;
  onRun: () => Promise<void>;
}

export function StillOwedCard({ purchase, pending, onRun }: StillOwedActions) {
  const colors = useColors();
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        ¿Ya la pagaste?
      </Text>
      <Text style={{ color: colors.text }}>Esta compra se recibió antes de usar Cuentas por pagar. No suma a lo que debes.</Text>
      <Text style={{ color: colors.textMuted }}>
        Si todavía se la debes al proveedor, márcala y desde ahí funciona como cualquier compra con saldo.
      </Text>
      <Button title="Todavía la debo" onPress={() => setConfirming(true)} />
      {confirming && (
        <Sheet title={`¿Todavía debes la ${purchase.purchaseNumber}?`} onClose={() => !pending && setConfirming(false)}>
          <Text style={{ color: colors.text }}>
            Pasa a sumar {purchaseMoney(purchase.total)} a lo que le debes a {purchase.supplier.name}. Después puedes anotar los pagos que
            ya hiciste, con su fecha real, y un plan.
          </Text>
          <Button
            title={pending ? 'Guardando...' : 'Sí, todavía la debo'}
            loading={pending}
            onPress={() => void onRun().finally(() => setConfirming(false))}
          />
          <Button title="Cancelar" variant="outline" disabled={pending} onPress={() => setConfirming(false)} />
        </Sheet>
      )}
    </View>
  );
}

export function UndoStillOwed({ pending, onRun }: Omit<StillOwedActions, 'purchase'>) {
  const colors = useColors();
  return (
    <View style={styles.undo}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ya no la debo"
        accessibilityState={{ disabled: pending, busy: pending }}
        disabled={pending}
        hitSlop={8}
        onPress={() => void onRun()}
        style={styles.link}>
        <Text style={{ color: colors.successText, fontSize: 16 }}>↩ Ya no la debo</Text>
      </Pressable>
      <Text style={[styles.note, { color: colors.textMuted }]}>Se puede deshacer mientras no tenga pagos ni rebajas.</Text>
    </View>
  );
}

export function DeleteOpeningBalanceSheet({ balance, onClose }: { balance: Purchase; onClose: () => void }) {
  const colors = useColors();
  const remove = useDeleteOpeningBalance(balance.id);
  return (
    <Sheet title="¿Borrar este saldo inicial?" onClose={() => !remove.isPending && onClose()}>
      <Text style={{ color: colors.text }}>
        Deja de sumar {purchaseMoney(balance.balance)} a lo que le debes a {balance.supplier.name}. El borrado queda en la Bitácora.
      </Text>
      {remove.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(remove.error)}
        </Text>
      )}
      <Button
        title={remove.isPending ? 'Borrando...' : 'Sí, borrar'}
        variant="destructive"
        loading={remove.isPending}
        onPress={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              announce('Saldo inicial borrado. Ya no suma a lo que debes.');
              onClose();
              if (router.canGoBack()) router.back();
              else router.replace('/settings/suppliers');
            },
          })
        }
      />
      <Button title="Cancelar" variant="outline" disabled={remove.isPending} onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  undo: { gap: 6, alignItems: 'center' },
  link: { minHeight: 44, justifyContent: 'center' },
  note: { fontSize: 13, textAlign: 'center' },
});
