import type { SymbolViewProps } from 'expo-symbols';

export interface CatalogItem {
  id: string;
  name: string;
  isActive: boolean;
}

export type CatalogValues = Record<string, string>;

export interface CatalogField {
  name: string;
  label: string;
  required?: boolean;
  multiline?: boolean;
  keyboard?: 'phone-pad';
  placeholder?: string;
  hint?: string;
  maxLength?: number;
  options?: { value: string; label: string }[];
  claimsConflict?: (message: string) => boolean;
  validate?: (value: string) => string | undefined;
}

export interface Catalog<Item extends CatalogItem = CatalogItem> {
  slug: string;
  title: string;
  intro: string;
  note?: string;
  activeHint?: string;
  deleteNote?: string;
  menu: { description: string; icon: SymbolViewProps['name']; tone?: 'accent' | 'destructive' };
  queryKey: readonly string[];
  affects: readonly (readonly string[])[];
  list(cursor: string | null): Promise<{ data: Item[]; pageInfo: { nextCursor: string | null } }>;
  create(values: CatalogValues, isActive: boolean): Promise<unknown>;
  update(id: string, values: CatalogValues, isActive: boolean): Promise<unknown>;
  deactivate(id: string): Promise<unknown>;
  remove(id: string): Promise<unknown>;
  subtitle(item: Item): string;
  values(item: Item): CatalogValues;
  fields: readonly CatalogField[];
  texts: {
    newTitle: string;
    editTitle: string;
    createButton: string;
    deleteButton: string;
    deleteTitle: string;
    notFound: string;
    created: string;
    updated: string;
    deleted: string;
  };
}
