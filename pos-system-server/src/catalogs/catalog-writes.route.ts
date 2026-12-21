import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  createBrand,
  createCategory,
  createPaymentMethod,
  createSeller,
  createUnitMeasure,
  deleteBrand,
  deleteCategory,
  deletePaymentMethod,
  deleteSeller,
  deleteUnitMeasure,
  updateBrand,
  updateCategory,
  updatePaymentMethod,
  updateSeller,
  updateUnitMeasure,
} from '@pos/core/catalog-writes';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';
import { brand, category, paymentMethod, paymentType, seller, unitMeasure } from './catalogs.schemas.js';

const name = z.string().trim().min(1, 'El nombre es requerido').max(255);
const description = z.string().trim().max(2000).nullish();
const abbreviation = z.string().trim().min(1, 'La abreviación es requerida').max(20);
const isActive = z.boolean().optional().describe('`false` lo desactiva y `true` lo reactiva');

const changes = <Shape extends z.ZodRawShape>(id: string, shape: Shape) =>
  component(
    id,
    z
      .strictObject(shape)
      .refine((value) => Object.values(value).some((field) => field !== undefined), 'Envía lo que quieres cambiar'),
    'Lo que cambia; lo que no se envía se queda como está',
  );

const categoryRequest = component('CategoryRequest', z.strictObject({ name, description, isActive }));
const categoryChange = changes('UpdateCategoryRequest', { name: name.optional(), description, isActive });

const brandRequest = component('BrandRequest', z.strictObject({ name, description, isActive }));
const brandChange = changes('UpdateBrandRequest', { name: name.optional(), description, isActive });

const paymentMethodRequest = component('PaymentMethodRequest', z.strictObject({ name, type: paymentType, isActive }));
const paymentMethodChange = changes('UpdatePaymentMethodRequest', {
  name: name.optional(),
  type: paymentType.optional(),
  isActive,
});

const sellerRequest = component('SellerRequest', z.strictObject({ name }));
const sellerChange = changes('UpdateSellerRequest', { name: name.optional(), isActive });

const unitMeasureRequest = component('UnitMeasureRequest', z.strictObject({ name, abbreviation, isActive }));
const unitMeasureChange = changes('UpdateUnitMeasureRequest', {
  name: name.optional(),
  abbreviation: abbreviation.optional(),
  isActive,
});

const categoryRemoved = component('CategoryRemoved', z.object({ id: z.string() }));
const brandRemoved = component('BrandRemoved', z.object({ id: z.string() }));
const paymentMethodRemoved = component('PaymentMethodRemoved', z.object({ id: z.string() }));
const sellerRemoved = component('SellerRemoved', z.object({ id: z.string() }));
const unitMeasureRemoved = component('UnitMeasureRemoved', z.object({ id: z.string() }));

const idParams = (what: string) => z.object({ id: z.uuid().describe(`Identificador ${what}`) });

const categoryParams = idParams('de la categoría');
const brandParams = idParams('de la marca');
const paymentMethodParams = idParams('del método de pago');
const sellerParams = idParams('del vendedor');
const unitMeasureParams = idParams('de la unidad de medida');

type Taxonomy = { id: string; name: string; description: string | null; isActive: boolean };

const toTaxonomy = ({ id, name, description, isActive }: Taxonomy) => ({ id, name, description, isActive });

const toPaymentMethod = (row: z.output<typeof paymentMethod>) => ({
  id: row.id,
  name: row.name,
  type: row.type,
  isActive: row.isActive,
});

const toSeller = ({ id, name, isActive, userId }: { id: string; name: string; isActive: boolean; userId: string | null }) => ({
  id,
  name,
  isActive,
  hasAccount: userId !== null,
});

const toUnitMeasure = ({ id, name, abbreviation, isActive }: z.output<typeof unitMeasure>) => ({
  id,
  name,
  abbreviation,
  isActive,
});

const TAG = 'Catálogo';

const write = { tag: TAG, access: 'session', problems: [409] } satisfies {
  tag: string;
  access: 'session';
  problems: [409];
};

export const createCatalogWriteRoutes = (actors: ActorResolver) => {
  const requireOwner = (req: Request) => actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });

  return [
    defineRoute({
      ...write,
      method: 'post',
      path: '/categories',
      operationId: 'createCategory',
      summary: 'Crear una categoría. Solo el propietario; 409 si el nombre ya existe',
      body: categoryRequest,
      responses: { 201: { description: 'La categoría creada', schema: category } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const input = validate(categoryRequest, req.body);
      return { status: 201, body: toTaxonomy(await createCategory(prisma, actor, input)) };
    }),
    defineRoute({
      ...write,
      method: 'patch',
      path: '/categories/:id',
      operationId: 'updateCategory',
      summary: 'Editar, desactivar o reactivar una categoría. Solo el propietario; 409 si el nombre ya existe',
      params: categoryParams,
      body: categoryChange,
      responses: { 200: { description: 'La categoría como quedó', schema: category } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(categoryParams, req.params);
      const input = validate(categoryChange, req.body);
      return { status: 200, body: toTaxonomy(await updateCategory(prisma, actor, id, input)) };
    }),
    defineRoute({
      tag: TAG,
      access: 'session',
      method: 'delete',
      path: '/categories/:id',
      operationId: 'deleteCategory',
      summary: 'Eliminar una categoría. Solo el propietario; los productos que la usan la conservan',
      params: categoryParams,
      responses: { 200: { description: 'La categoría eliminada', schema: categoryRemoved } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(categoryParams, req.params);
      await deleteCategory(prisma, actor, id);
      return { status: 200, body: { id } };
    }),
    defineRoute({
      ...write,
      method: 'post',
      path: '/brands',
      operationId: 'createBrand',
      summary: 'Crear una marca. Solo el propietario; 409 si el nombre ya existe',
      body: brandRequest,
      responses: { 201: { description: 'La marca creada', schema: brand } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const input = validate(brandRequest, req.body);
      return { status: 201, body: toTaxonomy(await createBrand(prisma, actor, input)) };
    }),
    defineRoute({
      ...write,
      method: 'patch',
      path: '/brands/:id',
      operationId: 'updateBrand',
      summary: 'Editar, desactivar o reactivar una marca. Solo el propietario; 409 si el nombre ya existe',
      params: brandParams,
      body: brandChange,
      responses: { 200: { description: 'La marca como quedó', schema: brand } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(brandParams, req.params);
      const input = validate(brandChange, req.body);
      return { status: 200, body: toTaxonomy(await updateBrand(prisma, actor, id, input)) };
    }),
    defineRoute({
      tag: TAG,
      access: 'session',
      method: 'delete',
      path: '/brands/:id',
      operationId: 'deleteBrand',
      summary: 'Eliminar una marca. Solo el propietario; los productos que la usan la conservan',
      params: brandParams,
      responses: { 200: { description: 'La marca eliminada', schema: brandRemoved } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(brandParams, req.params);
      await deleteBrand(prisma, actor, id);
      return { status: 200, body: { id } };
    }),
    defineRoute({
      ...write,
      method: 'post',
      path: '/payment-methods',
      operationId: 'createPaymentMethod',
      summary: 'Crear un método de pago. Solo el propietario; 409 si el nombre ya existe',
      body: paymentMethodRequest,
      responses: { 201: { description: 'El método de pago creado', schema: paymentMethod } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const input = validate(paymentMethodRequest, req.body);
      return { status: 201, body: toPaymentMethod(await createPaymentMethod(prisma, actor, input)) };
    }),
    defineRoute({
      ...write,
      method: 'patch',
      path: '/payment-methods/:id',
      operationId: 'updatePaymentMethod',
      summary: 'Editar, desactivar o reactivar un método de pago. Solo el propietario; 409 si el nombre ya existe',
      params: paymentMethodParams,
      body: paymentMethodChange,
      responses: { 200: { description: 'El método de pago como quedó', schema: paymentMethod } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(paymentMethodParams, req.params);
      const input = validate(paymentMethodChange, req.body);
      return { status: 200, body: toPaymentMethod(await updatePaymentMethod(prisma, actor, id, input)) };
    }),
    defineRoute({
      tag: TAG,
      access: 'session',
      method: 'delete',
      path: '/payment-methods/:id',
      operationId: 'deletePaymentMethod',
      summary: 'Eliminar un método de pago. Solo el propietario; las ventas que lo usan lo conservan',
      params: paymentMethodParams,
      responses: { 200: { description: 'El método de pago eliminado', schema: paymentMethodRemoved } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(paymentMethodParams, req.params);
      await deletePaymentMethod(prisma, actor, id);
      return { status: 200, body: { id } };
    }),
    defineRoute({
      ...write,
      method: 'post',
      path: '/sellers',
      operationId: 'createSeller',
      summary: 'Crear un vendedor sin cuenta. Solo el propietario; 409 si el nombre ya existe',
      body: sellerRequest,
      responses: { 201: { description: 'El vendedor creado', schema: seller } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const input = validate(sellerRequest, req.body);
      return { status: 201, body: toSeller(await createSeller(prisma, actor, input)) };
    }),
    defineRoute({
      ...write,
      method: 'patch',
      path: '/sellers/:id',
      operationId: 'updateSeller',
      summary:
        'Editar, desactivar o reactivar un vendedor. Solo el propietario; 403 si es el vendedor de una cuenta, 409 si el nombre ya existe',
      params: sellerParams,
      body: sellerChange,
      responses: { 200: { description: 'El vendedor como quedó', schema: seller } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(sellerParams, req.params);
      const input = validate(sellerChange, req.body);
      return { status: 200, body: toSeller(await updateSeller(prisma, actor, id, input)) };
    }),
    defineRoute({
      tag: TAG,
      access: 'session',
      method: 'delete',
      path: '/sellers/:id',
      operationId: 'deleteSeller',
      summary: 'Eliminar un vendedor. Solo el propietario; 403 si es el vendedor de una cuenta',
      params: sellerParams,
      responses: { 200: { description: 'El vendedor eliminado', schema: sellerRemoved } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(sellerParams, req.params);
      await deleteSeller(prisma, actor, id);
      return { status: 200, body: { id } };
    }),
    defineRoute({
      ...write,
      method: 'post',
      path: '/unit-measures',
      operationId: 'createUnitMeasure',
      summary: 'Crear una unidad de medida. Solo el propietario; 409 si el nombre o la abreviación ya existen',
      body: unitMeasureRequest,
      responses: { 201: { description: 'La unidad de medida creada', schema: unitMeasure } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const input = validate(unitMeasureRequest, req.body);
      return { status: 201, body: toUnitMeasure(await createUnitMeasure(prisma, actor, input)) };
    }),
    defineRoute({
      ...write,
      method: 'patch',
      path: '/unit-measures/:id',
      operationId: 'updateUnitMeasure',
      summary:
        'Editar, desactivar o reactivar una unidad de medida. Solo el propietario; 409 si el nombre o la abreviación ya existen',
      params: unitMeasureParams,
      body: unitMeasureChange,
      responses: { 200: { description: 'La unidad de medida como quedó', schema: unitMeasure } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(unitMeasureParams, req.params);
      const input = validate(unitMeasureChange, req.body);
      return { status: 200, body: toUnitMeasure(await updateUnitMeasure(prisma, actor, id, input)) };
    }),
    defineRoute({
      ...write,
      method: 'delete',
      path: '/unit-measures/:id',
      operationId: 'deleteUnitMeasure',
      summary: 'Eliminar una unidad de medida. Solo el propietario; 409 si algún producto la usa',
      params: unitMeasureParams,
      responses: { 200: { description: 'La unidad de medida eliminada', schema: unitMeasureRemoved } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(unitMeasureParams, req.params);
      await deleteUnitMeasure(prisma, actor, id);
      return { status: 200, body: { id } };
    }),
  ];
};
