import type { CashRegister, Store } from '@pos/dto-types';

export const CONFIGURATION_PAGE_SIZE = 100;

export type WebStore = Store;

export type WebCashRegister = Omit<CashRegister, 'storeName'> & { store: { id: string; name: string } };

interface StoresQuery {
  status: 'active' | 'inactive' | 'all';
  includeDeleted?: 'true';
  cursor?: string;
  limit: number;
}

interface CashRegistersQuery {
  status: 'all';
  storeId?: string;
  cursor?: string;
  limit: number;
}

export function toStoresQuery(
  isActive: boolean | undefined,
  includeDeleted: boolean,
  cursor: string | undefined,
): StoresQuery {
  const status = isActive === undefined ? 'all' : isActive ? 'active' : 'inactive';
  return {
    status,
    ...(includeDeleted ? { includeDeleted: 'true' as const } : {}),
    ...(cursor ? { cursor } : {}),
    limit: CONFIGURATION_PAGE_SIZE,
  };
}

export function toCashRegistersQuery(storeId: string | undefined, cursor: string | undefined): CashRegistersQuery {
  return {
    status: 'all',
    ...(storeId ? { storeId } : {}),
    ...(cursor ? { cursor } : {}),
    limit: CONFIGURATION_PAGE_SIZE,
  };
}

export function toWebCashRegister({ storeName, ...register }: CashRegister): WebCashRegister {
  return { ...register, store: { id: register.storeId, name: storeName } };
}
