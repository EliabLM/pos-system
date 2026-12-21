import { OwnerOnly } from '@/features/audit/owner-only';
import { SellersTab } from './sellers-tab';

export function TeamScreen() {
  return (
    <OwnerOnly>
      <SellersTab />
    </OwnerOnly>
  );
}
