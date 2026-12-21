import type { Catalog } from './catalog';
import { stores } from './stores';

export const CATALOGS: readonly Catalog[] = [stores];

export const catalogOf = (slug: string | undefined) => CATALOGS.find((catalog) => catalog.slug === slug);
