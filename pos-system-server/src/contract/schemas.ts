import { z } from 'zod';
import type { Problem } from '../shared/infra/http/problem.js';

/**
 * The named schemas of the contract: each one is a `components.schemas` entry,
 * and a type of the same name in `@pos/dto-types`.
 */
export const components = z.registry<{ id: string; description?: string }>();

export function component<Schema extends z.ZodType>(id: string, schema: Schema, description?: string): Schema {
  components.add(schema, description ? { id, description } : { id });
  return schema;
}

export const invalidFieldSchema = component(
  'InvalidField',
  z.object({ field: z.string().describe('Ruta del campo, como `items.0.quantity`'), message: z.string() }),
);

export const stockShortageSchema = component(
  'StockShortage',
  z.object({
    productId: z.string(),
    productName: z.string(),
    requested: z.int().describe('Unidades que pide la venta'),
    available: z.int().describe('Unidades disponibles'),
  }),
  'Producto sin stock suficiente para la venta',
);

export const problemSchema = component(
  'Problem',
  z.object({
    type: z.string().describe('Identificador estable del error, como `urn:pos-agil:problem:forbidden`'),
    title: z.string(),
    status: z.int(),
    detail: z.string().describe('Mensaje para mostrar a la persona'),
    errors: z.array(invalidFieldSchema).optional().describe('Campos inválidos (solo en 422)'),
    shortages: z.array(stockShortageSchema).optional().describe('Lo que falta por producto (solo en el 409 de stock insuficiente)'),
  }) satisfies z.ZodType<Problem>,
  'Formato único de error de /api/v1 (RFC 9457)',
);

/** Query of every paginated list. */
export const pageQuerySchema = z.object({
  cursor: z.string().min(1).optional().describe('`pageInfo.nextCursor` de la página anterior; sin él, la primera'),
  limit: z.coerce.number().int().min(1).max(100).default(20).describe('Cuántos elementos traer'),
});

export type PageQuery = z.output<typeof pageQuerySchema>;

const pageInfoSchema = component(
  'PageInfo',
  z.object({
    nextCursor: z.string().nullable().describe('Cursor opaco de la página siguiente; `null` en la última'),
  }),
);

/** The response of a paginated list of `item`, published as `<name>`. */
export const pageOf = <Item extends z.ZodType>(name: string, item: Item) =>
  component(name, z.object({ data: z.array(item), pageInfo: pageInfoSchema }));
