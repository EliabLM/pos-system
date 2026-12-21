import { ApiClientError } from '@pos/api-client';
import type { Supplier } from '@pos/dto-types';
import { useState } from 'react';
import { Text } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { ActionButton, Failure } from '@/features/settings/form-parts';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { useDeleteSupplier, useUpdateSupplier } from './use-suppliers';

export function ToggleSupplier({ supplier }: { supplier: Supplier }) {
  const colors = useColors();
  const update = useUpdateSupplier(supplier.id);
  const [confirming, setConfirming] = useState(false);
  const verb = supplier.isActive ? 'desactivar' : 'activar';
  const title = `${supplier.isActive ? 'Desactivar' : 'Activar'} proveedor`;

  const close = () => {
    if (!update.isPending) setConfirming(false);
  };

  const confirm = () =>
    update.mutate(
      { isActive: !supplier.isActive },
      {
        onSuccess: () => {
          setConfirming(false);
          announce(`Proveedor ${supplier.isActive ? 'desactivado' : 'activado'} exitosamente`);
        },
      },
    );

  return (
    <>
      <ActionButton
        title={title}
        icon={{ ios: 'power', android: 'power_settings_new', web: 'power_settings_new' }}
        onPress={() => {
          update.reset();
          setConfirming(true);
        }}
      />
      {confirming && (
        <Sheet title={`¿${title}?`} onClose={close}>
          <Text style={{ color: colors.text }}>
            ¿Estás seguro de {verb} a {supplier.name}?
            {supplier.isActive ? ' No saldrá al crear compras; sus compras anteriores se conservan.' : ''}
          </Text>
          {update.error && <Failure error={update.error} />}
          <Button title="Aceptar" loading={update.isPending} onPress={confirm} />
          <Button title="Cancelar" variant="outline" onPress={close} />
        </Sheet>
      )}
    </>
  );
}

interface DeleteSupplierProps {
  supplier: Supplier;
  disabled?: boolean;
  onDeleted: () => void;
  onDeactivated: () => void;
}

export function DeleteSupplier({ supplier, disabled, onDeleted, onDeactivated }: DeleteSupplierProps) {
  const colors = useColors();
  const remove = useDeleteSupplier(supplier.id);
  const deactivate = useUpdateSupplier(supplier.id);
  const [confirming, setConfirming] = useState(false);
  const inUse = remove.error instanceof ApiClientError && remove.error.status === 422 ? remove.error : null;

  const close = () => {
    if (!remove.isPending && !deactivate.isPending) setConfirming(false);
  };

  const confirm = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false);
        announce('Proveedor eliminado exitosamente');
        onDeleted();
      },
    });

  const deactivateInstead = () =>
    deactivate.mutate(
      { isActive: false },
      {
        onSuccess: () => {
          setConfirming(false);
          announce('Proveedor desactivado exitosamente');
          onDeactivated();
        },
      },
    );

  return (
    <>
      <ActionButton
        title="Eliminar proveedor"
        icon={{ ios: 'trash', android: 'delete', web: 'delete' }}
        danger
        disabled={disabled}
        onPress={() => {
          remove.reset();
          deactivate.reset();
          setConfirming(true);
        }}
      />
      {confirming && (
        <Sheet title={inUse ? 'No se puede eliminar' : '¿Eliminar proveedor?'} onClose={close}>
          <Text style={{ color: colors.text }}>
            {inUse
              ? inUse.message.replace('Desactívelo', 'Desactívalo')
              : `¿Estás seguro de eliminar a ${supplier.name}? Esta acción no se puede deshacer.`}
          </Text>
          {!inUse && remove.error && <Failure error={remove.error} />}
          {deactivate.error && <Failure error={deactivate.error} />}
          {inUse ? (
            <>
              {supplier.isActive && (
                <Button title="Desactivar en su lugar" loading={deactivate.isPending} onPress={deactivateInstead} />
              )}
              <Button title="Entendido" variant="outline" onPress={close} />
            </>
          ) : (
            <>
              <Button title="Sí, eliminar" variant="destructive" loading={remove.isPending} onPress={confirm} />
              <Button title="Cancelar" variant="outline" onPress={close} />
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
