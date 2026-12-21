import { unwrap } from '@pos/api-client';
import type { PaymentMethod } from '@pos/dto-types';

import { api } from '@/features/session/app-session';
import { byId } from './by-id';
import type { Catalog, CatalogValues } from './catalog';

type PaymentType = PaymentMethod['type'];

const TYPE_LABELS: Record<PaymentType, string> = {
  CARD: 'Tarjeta',
  CASH: 'Efectivo',
  CHECK: 'Cheque',
  CREDIT: 'Crédito',
  TRANSFER: 'Transferencia',
  OTHER: 'Otro',
};

const isPaymentType = (value: string): value is PaymentType => value in TYPE_LABELS;

const body = ({ name = '', type = '' }: CatalogValues) => ({ name, type: isPaymentType(type) ? type : 'OTHER' });

export const paymentMethods: Catalog<PaymentMethod> = {
  slug: 'payment-methods',
  title: 'Métodos de pago',
  intro: 'Los medios con que te pagan. Los activos aparecen al vender.',
  activeHint: 'Aparece al vender',
  deleteNote: 'lo que ya lo usa lo conserva',
  menu: { description: 'Con qué te pagan', icon: { ios: 'creditcard', android: 'receipt_long' }, tone: 'destructive' },
  queryKey: ['payment-methods', 'settings'],
  affects: [['payment-methods'], ['sales'], ['shift'], ['reports'], ['dashboard']],
  list: (cursor) =>
    unwrap(
      api.GET('/api/v1/payment-methods', {
        params: { query: { status: 'all', limit: 100, ...(cursor ? { cursor } : {}) } },
      }),
    ),
  create: (values, isActive) => unwrap(api.POST('/api/v1/payment-methods', { body: { ...body(values), isActive } })),
  update: (id, values, isActive) =>
    unwrap(api.PATCH('/api/v1/payment-methods/{id}', { ...byId(id), body: { ...body(values), isActive } })),
  deactivate: (id) => unwrap(api.PATCH('/api/v1/payment-methods/{id}', { ...byId(id), body: { isActive: false } })),
  remove: (id) => unwrap(api.DELETE('/api/v1/payment-methods/{id}', byId(id))),
  subtitle: ({ type }) => TYPE_LABELS[type],
  values: ({ name, type }) => ({ name, type }),
  fields: [
    {
      name: 'name',
      label: 'Nombre',
      required: true,
      validate: (value) =>
        !value ? 'El nombre es requerido' : value.length < 3 ? 'Debe ingresar mínimo 3 caracteres' : undefined,
    },
    {
      name: 'type',
      label: 'Tipo de método de pago',
      required: true,
      placeholder: 'Selecciona un tipo de método de pago',
      options: Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
      validate: (value) => (isPaymentType(value) ? undefined : 'El tipo de método de pago es requerido'),
    },
  ],
  texts: {
    newTitle: 'Nuevo método',
    editTitle: 'Editar método',
    createButton: 'Crear método de pago',
    deleteButton: 'Eliminar método de pago',
    deleteTitle: '¿Eliminar este método de pago?',
    notFound: 'Método de pago no encontrado',
    created: 'Método de pago creado exitosamente',
    updated: 'Método de pago actualizado exitosamente',
    deleted: 'Método de pago eliminado exitosamente',
  },
};
