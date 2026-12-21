import type { Supplier } from '@pos/dto-types';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { OwnerOnly } from '@/features/audit/owner-only';
import { announce } from '@/features/expenses/notice';
import { Form } from '@/features/settings/form-parts';
import { Button } from '@/ui/button';
import { DeleteSupplier } from './supplier-actions';
import { SupplierFields, useSupplierDraft } from './supplier-fields';
import { SupplierRoute } from './supplier-route';
import { useCreateSupplier, useUpdateSupplier } from './use-suppliers';

export function NewSupplierScreen() {
  return (
    <OwnerOnly>
      <NewSupplier />
    </OwnerOnly>
  );
}

export function EditSupplierScreen() {
  return <SupplierRoute>{(supplier, failure) => <EditSupplier supplier={supplier} failure={failure} />}</SupplierRoute>;
}

const backToList = () => router.dismissTo('/settings/suppliers');

function NewSupplier() {
  const create = useCreateSupplier();
  const form = useSupplierDraft(undefined, create.reset);

  function save() {
    const body = form.check();
    if (!body) return;
    create.mutate(body, {
      onSuccess: () => {
        announce('Proveedor creado exitosamente');
        backToList();
      },
    });
  }

  return (
    <Form title="Nuevo proveedor" footer={<Button title="Crear proveedor" loading={create.isPending} onPress={save} />}>
      <SupplierFields form={form} error={create.error} disabled={create.isPending} />
    </Form>
  );
}

function EditSupplier({ supplier, failure }: { supplier: Supplier; failure: ReactNode }) {
  const update = useUpdateSupplier(supplier.id);
  const form = useSupplierDraft(supplier, update.reset);

  function save() {
    const body = form.check();
    if (!body) return;
    update.mutate(body, {
      onSuccess: () => {
        announce('Proveedor actualizado exitosamente');
        router.back();
      },
    });
  }

  return (
    <Form
      title="Editar proveedor"
      footer={<Button title="Guardar cambios" loading={update.isPending} onPress={save} />}>
      {failure}
      <SupplierFields form={form} error={update.error} disabled={update.isPending} />
      <DeleteSupplier
        supplier={supplier}
        disabled={update.isPending}
        onDeleted={backToList}
        onDeactivated={() => router.back()}
      />
    </Form>
  );
}
