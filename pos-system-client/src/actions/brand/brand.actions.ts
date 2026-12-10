'use server';

import { findBrands } from '@pos/core/catalogs';
import {
  createBrand as createBrandInCore,
  deleteBrand,
  updateBrand as updateBrandInCore,
} from '@pos/core/catalog-writes';
import { Brand, MembershipRole } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import {
  createBrandInputSchema,
  updateBrandInputSchema,
  type CreateBrandInput,
  type UpdateBrandInput,
} from './brand.schemas';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const invalidBrandId = () => invalidInput('ID de la marca es requerido');

const handleError = (error: unknown, context: string) => {
  const refused = actorErrorResponse(error) ?? ruleResponse(error);
  if (refused) return refused;
  console.error(`Error ${context}:`, error);
  return internalError();
};

// CREATE
export const createBrand = async (input: CreateBrandInput): Promise<ActionResponse<Brand | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createBrandInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const newBrand = await createBrandInCore(prisma, actor, parsed.data);

    return { status: 201, message: 'Marca creada exitosamente', data: newBrand };
  } catch (error) {
    return handleError(error, 'creating brand');
  }
};

// GET MANY (any member)
export const getBrands = async (isActive?: boolean): Promise<ActionResponse<Brand[] | null>> => {
  try {
    const actor = await requireActor();

    const status = typeof isActive === 'boolean' ? (isActive ? 'active' : 'inactive') : 'all';
    const brands = await findBrands(prisma, actor, { status });

    return { status: 200, message: 'Marcas obtenidas exitosamente', data: brands };
  } catch (error) {
    return handleError(error, 'fetching brands');
  }
};

// UPDATE
export const updateBrand = async (
  brandId: string,
  input: UpdateBrandInput
): Promise<ActionResponse<Brand | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(brandId);
    if (!id.success) return invalidBrandId();
    const parsed = updateBrandInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const updatedBrand = await updateBrandInCore(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Marca actualizada exitosamente', data: updatedBrand };
  } catch (error) {
    return handleError(error, 'updating brand');
  }
};

// SOFT DELETE
export const softDeleteBrand = async (brandId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(brandId);
    if (!id.success) return invalidBrandId();

    await deleteBrand(prisma, actor, id.data);

    return { status: 200, message: 'Marca eliminada (soft) exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'soft deleting brand');
  }
};
