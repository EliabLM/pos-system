import { unwrap } from '@pos/api-client';
import type { UnitMeasure } from '@pos/dto-types';

import { api } from '@/features/session/app-session';
import { byId } from './by-id';
import type { Catalog, CatalogValues } from './catalog';

const body = ({ name = '', abbreviation = '' }: CatalogValues) => ({ name, abbreviation });

export const unitMeasures: Catalog<UnitMeasure> = {
  slug: 'unit-measures',
  title: 'Unidades de medida',
  intro: 'Cómo se cuenta cada producto al vender y en el stock.',
  menu: { description: 'Cómo se cuenta cada producto', icon: { ios: 'ruler', android: 'straighten' } },
  queryKey: ['unit-measures', 'settings'],
  affects: [['unit-measures'], ['product-form', 'units'], ['products'], ['product']],
  list: (cursor) =>
    unwrap(
      api.GET('/api/v1/unit-measures', {
        params: { query: { status: 'all', limit: 100, ...(cursor ? { cursor } : {}) } },
      }),
    ),
  create: (values, isActive) => unwrap(api.POST('/api/v1/unit-measures', { body: { ...body(values), isActive } })),
  update: (id, values, isActive) =>
    unwrap(api.PATCH('/api/v1/unit-measures/{id}', { ...byId(id), body: { ...body(values), isActive } })),
  deactivate: (id) => unwrap(api.PATCH('/api/v1/unit-measures/{id}', { ...byId(id), body: { isActive: false } })),
  remove: (id) => unwrap(api.DELETE('/api/v1/unit-measures/{id}', byId(id))),
  subtitle: ({ abbreviation, productCount }) =>
    productCount === undefined
      ? abbreviation
      : `${abbreviation} · ${productCount.toLocaleString('es-CO')} ${productCount === 1 ? 'producto' : 'productos'}`,
  values: ({ name, abbreviation }) => ({ name, abbreviation }),
  fields: [
    {
      name: 'name',
      label: 'Nombre',
      required: true,
      placeholder: 'Ej: Botella, Litro, Unidad',
      validate: (value) =>
        !value ? 'El nombre es requerido' : value.length < 2 ? 'Debe ingresar mínimo 2 caracteres' : undefined,
    },
    {
      name: 'abbreviation',
      label: 'Abreviación',
      required: true,
      placeholder: 'Ej: bot, L, un',
      hint: 'Se ve junto a la cantidad: 2 kg, 3 und.',
      claimsConflict: (message) => message.includes('abreviación'),
      validate: (value) =>
        !value ? 'La abreviación es requerida' : value.length > 10 ? 'Máximo 10 caracteres' : undefined,
    },
  ],
  texts: {
    newTitle: 'Nueva unidad',
    editTitle: 'Editar unidad',
    createButton: 'Crear unidad',
    deleteButton: 'Eliminar unidad',
    deleteTitle: '¿Eliminar esta unidad?',
    notFound: 'Unidad de medida no encontrada',
    created: 'Unidad de medida creada exitosamente',
    updated: 'Unidad de medida actualizada exitosamente',
    deleted: 'Unidad de medida eliminada exitosamente',
  },
};
