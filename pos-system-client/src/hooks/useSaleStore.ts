import { useMyOpenShift } from '@/hooks/useShifts';
import { useStore } from '@/store';

export const useSaleStore = () => {
  const user = useStore((state) => state.user);
  const openShift = useMyOpenShift();
  const shiftStoreId =
    user?.role === 'OWNER' ? openShift.data?.shift.cashRegister.store.id : undefined;

  return { shiftStoreId, defaultStoreId: shiftStoreId ?? user?.storeId ?? '' };
};
