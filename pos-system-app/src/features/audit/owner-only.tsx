import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';

import { useKnownRole } from '@/features/session/app-session';

export function OwnerOnly({ children }: { children: ReactNode }) {
  return useKnownRole() === 'OWNER' ? children : <Redirect href="/" />;
}
