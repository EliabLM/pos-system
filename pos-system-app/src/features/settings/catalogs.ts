import type { Catalog } from './catalog';
import { paymentMethods } from './payment-methods';
import { stores } from './stores';
import { brands, categories } from './taxonomy';
import { unitMeasures } from './unit-measures';

export const CATALOGS: readonly Catalog[] = [stores, categories, brands, unitMeasures, paymentMethods];

export const catalogOf = (slug: string | undefined) => CATALOGS.find((catalog) => catalog.slug === slug);
