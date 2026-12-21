import { unwrap } from '@pos/api-client';
import type { Brand, Category } from '@pos/dto-types';

import { api } from '@/features/session/app-session';
import { byId } from './by-id';
import type { Catalog, CatalogField, CatalogValues } from './catalog';

const body = ({ name = '', description = '' }: CatalogValues) => ({ name, description: description || null });

const everything = (cursor: string | null) => ({
  params: { query: { status: 'all' as const, limit: 100, ...(cursor ? { cursor } : {}) } },
});

const fields: readonly CatalogField[] = [
  {
    name: 'name',
    label: 'Nombre',
    required: true,
    validate: (value) =>
      !value ? 'El nombre es requerido' : value.length < 3 ? 'Debe ingresar mínimo 3 caracteres' : undefined,
  },
  { name: 'description', label: 'Descripción', multiline: true },
];

const shared = {
  deleteNote: 'lo que ya la usa la conserva',
  subtitle: ({ description }: Category) => description ?? '',
  values: ({ name, description }: Category) => ({ name, description: description ?? '' }),
  fields,
};

export const categories: Catalog<Category> = {
  ...shared,
  slug: 'categories',
  title: 'Categorías',
  intro: 'Agrupan los productos en el catálogo, los filtros y los reportes.',
  menu: { description: 'Grupos de productos', icon: { ios: 'tag', android: 'sell' } },
  queryKey: ['categories', 'settings'],
  affects: [['categories'], ['product-form', 'categories'], ['products'], ['product'], ['reports']],
  list: (cursor) => unwrap(api.GET('/api/v1/categories', everything(cursor))),
  create: (values, isActive) => unwrap(api.POST('/api/v1/categories', { body: { ...body(values), isActive } })),
  update: (id, values, isActive) =>
    unwrap(api.PATCH('/api/v1/categories/{id}', { ...byId(id), body: { ...body(values), isActive } })),
  deactivate: (id) => unwrap(api.PATCH('/api/v1/categories/{id}', { ...byId(id), body: { isActive: false } })),
  remove: (id) => unwrap(api.DELETE('/api/v1/categories/{id}', byId(id))),
  texts: {
    newTitle: 'Nueva categoría',
    editTitle: 'Editar categoría',
    createButton: 'Crear categoría',
    deleteButton: 'Eliminar categoría',
    deleteTitle: '¿Eliminar esta categoría?',
    notFound: 'Categoría no encontrada',
    created: 'Categoría creada exitosamente',
    updated: 'Categoría actualizada exitosamente',
    deleted: 'Categoría eliminada exitosamente',
  },
};

export const brands: Catalog<Brand> = {
  ...shared,
  slug: 'brands',
  title: 'Marcas',
  intro: 'La marca de cada producto, para buscar y filtrar.',
  menu: { description: 'Marca de cada producto', icon: { ios: 'seal', android: 'label' } },
  queryKey: ['brands', 'settings'],
  affects: [['brands'], ['product-form', 'brands'], ['products'], ['product'], ['reports']],
  list: (cursor) => unwrap(api.GET('/api/v1/brands', everything(cursor))),
  create: (values, isActive) => unwrap(api.POST('/api/v1/brands', { body: { ...body(values), isActive } })),
  update: (id, values, isActive) =>
    unwrap(api.PATCH('/api/v1/brands/{id}', { ...byId(id), body: { ...body(values), isActive } })),
  deactivate: (id) => unwrap(api.PATCH('/api/v1/brands/{id}', { ...byId(id), body: { isActive: false } })),
  remove: (id) => unwrap(api.DELETE('/api/v1/brands/{id}', byId(id))),
  texts: {
    newTitle: 'Nueva marca',
    editTitle: 'Editar marca',
    createButton: 'Crear marca',
    deleteButton: 'Eliminar marca',
    deleteTitle: '¿Eliminar esta marca?',
    notFound: 'Marca no encontrada',
    created: 'Marca creada exitosamente',
    updated: 'Marca actualizada exitosamente',
    deleted: 'Marca eliminada exitosamente',
  },
};
