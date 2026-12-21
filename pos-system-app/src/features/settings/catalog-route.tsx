import { Redirect, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';

import { OwnerOnly } from '@/features/audit/owner-only';
import type { Catalog } from './catalog';
import { catalogOf } from './catalogs';

export function CatalogRoute({ children }: { children: (catalog: Catalog) => ReactNode }) {
  const { section } = useLocalSearchParams<{ section: string }>();
  const catalog = catalogOf(section);
  return <OwnerOnly>{catalog ? children(catalog) : <Redirect href="/settings" />}</OwnerOnly>;
}
