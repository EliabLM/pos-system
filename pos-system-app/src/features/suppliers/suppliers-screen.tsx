import type { Supplier } from '@pos/dto-types';
import { router } from 'expo-router';

import { OwnerOnly } from '@/features/audit/owner-only';
import { SettingsList } from '@/features/settings/settings-list';
import { useSuppliers } from './use-suppliers';

export function SuppliersScreen() {
  return (
    <OwnerOnly>
      <Suppliers />
    </OwnerOnly>
  );
}

const SEARCHED = ['name', 'contactName', 'email', 'phone', 'taxId'] as const;

const subtitle = ({ contactName, taxId }: Supplier) =>
  [contactName, taxId && `NIT ${taxId}`].filter(Boolean).join(' · ');

function Suppliers() {
  return (
    <SettingsList
      title="Proveedores"
      intro="A quién le compras. Los activos aparecen al crear una compra."
      read={useSuppliers()}
      matches={(supplier, wanted) =>
        SEARCHED.some((field) => (supplier[field] ?? '').toLocaleLowerCase('es').includes(wanted))
      }
      subtitle={subtitle}
      onNew={() => router.push('/settings/suppliers/new')}
      onOpen={(supplier) => router.push({ pathname: '/settings/suppliers/[id]', params: { id: supplier.id } })}
    />
  );
}
