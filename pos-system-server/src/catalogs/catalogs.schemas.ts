import { z } from 'zod';
import { component } from '../contract/schemas.js';

export const paymentType = z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']);

export const paymentMethod = component(
  'PaymentMethod',
  z.object({ id: z.string(), name: z.string(), type: paymentType, isActive: z.boolean() }),
);

export const seller = component(
  'Seller',
  z.object({
    id: z.string(),
    name: z.string(),
    isActive: z.boolean(),
    hasAccount: z.boolean().describe('Es el vendedor propio de una cuenta: se administra desde Usuarios'),
  }),
);

const taxonomy = () =>
  z.object({ id: z.string(), name: z.string(), description: z.string().nullable(), isActive: z.boolean() });

export const category = component('Category', taxonomy());

export const brand = component('Brand', taxonomy());

export const unitMeasure = component(
  'UnitMeasure',
  z.object({
    id: z.string(),
    name: z.string(),
    abbreviation: z.string(),
    isActive: z.boolean(),
    productCount: z.number().int().optional().describe('Productos sin borrar que la usan; solo viene en la lista'),
  }),
);
