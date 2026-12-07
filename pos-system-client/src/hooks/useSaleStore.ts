import { useMyOpenShift } from '@/hooks/useShifts';
import { useStore } from '@/store';

/**
 * Store a new sale starts with: the OWNER sells where its open shift is (#180,
 * #205); otherwise, and for an ADMIN, the user's assigned store.
 */
export const useSaleStore = () => {
  const user = useStore((state) => state.user);
  const openShift = useMyOpenShift();
  const shiftStoreId =
    user?.role === 'OWNER' ? openShift.data?.shift.cashRegister.store.id : undefined;

  return { shiftStoreId, defaultStoreId: shiftStoreId ?? user?.storeId ?? '' };
};
