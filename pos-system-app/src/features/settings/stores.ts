import { unwrap } from '@pos/api-client';
import type { Store } from '@pos/dto-types';

import { api } from '@/features/session/app-session';
import type { Catalog, CatalogValues } from './catalog';

const body = ({ name = '', description = '', address = '', city = '', department = '', phone = '' }: CatalogValues) => ({
  name,
  description,
  address,
  city,
  department,
  phone,
});

const byId = (id: string) => ({ params: { path: { id } } });

export const stores: Catalog<Store> = {
  slug: 'stores',
  title: 'Tiendas',
  intro: 'Tus locales. Cada venta y cada caja pertenecen a una tienda.',
  note: 'Toda tienda nueva nace con su «Caja principal».',
  menu: {
    description: 'Locales, dirección y prefijo',
    icon: { ios: 'storefront', android: 'storefront' },
    tone: 'accent',
  },
  queryKey: ['stores', 'settings'],
  affects: [['stores'], ['expenses', 'stores'], ['members'], ['shift'], ['dashboard']],
  list: (cursor) =>
    unwrap(api.GET('/api/v1/stores', { params: { query: { status: 'all', limit: 100, ...(cursor ? { cursor } : {}) } } })),
  create: (values, isActive) => unwrap(api.POST('/api/v1/stores', { body: { ...body(values), isActive } })),
  update: (id, values, isActive) =>
    unwrap(api.PATCH('/api/v1/stores/{id}', { ...byId(id), body: { ...body(values), isActive } })),
  deactivate: (id) => unwrap(api.PATCH('/api/v1/stores/{id}', { ...byId(id), body: { isActive: false } })),
  remove: (id) => unwrap(api.DELETE('/api/v1/stores/{id}', byId(id))),
  subtitle: ({ address, saleNumberPrefix, lastSaleNumber }) =>
    [
      address,
      `prefijo ${saleNumberPrefix}`,
      `${lastSaleNumber.toLocaleString('es-CO')} ${lastSaleNumber === 1 ? 'venta' : 'ventas'}`,
    ].join(' · '),
  values: ({ name, description, address, city, department, phone }) => ({
    name,
    description: description ?? '',
    address,
    city: city ?? '',
    department: department ?? '',
    phone: phone ?? '',
  }),
  fields: [
    {
      name: 'name',
      label: 'Nombre',
      required: true,
      validate: (value) =>
        !value ? 'El nombre es requerido' : value.length < 3 ? 'Debe ingresar mínimo 3 caracteres' : undefined,
    },
    { name: 'description', label: 'Descripción', multiline: true },
    {
      name: 'address',
      label: 'Dirección',
      required: true,
      validate: (value) => (value ? undefined : 'La dirección es requerida'),
    },
    { name: 'city', label: 'Ciudad' },
    { name: 'department', label: 'Departamento' },
    { name: 'phone', label: 'Teléfono', keyboard: 'phone-pad' },
  ],
  texts: {
    newTitle: 'Nueva tienda',
    editTitle: 'Editar tienda',
    createButton: 'Crear tienda',
    deleteButton: 'Eliminar tienda',
    deleteTitle: '¿Eliminar esta tienda?',
    notFound: 'Tienda no encontrada',
    created: 'Tienda creada exitosamente',
    updated: 'Tienda actualizada exitosamente',
    deleted: 'Tienda eliminada exitosamente',
  },
};
