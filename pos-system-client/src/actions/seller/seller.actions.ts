'use server';

import { MembershipRole, Prisma, Seller } from '@/generated/prisma';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import {
  firstIssue,
  idSchema,
  internalError,
  invalidInput,
  paginationSchema,
  type PaginationInput,
} from '../common.schemas';
import {
  createSellerInputSchema,
  sellerFiltersSchema,
  updateSellerInputSchema,
  type CreateSellerInput,
  type SellerFiltersInput,
  type UpdateSellerInput,
} from './seller.schemas';

/**
 * Vendedores (#75): personas a las que se atribuye una venta, sin cuenta ni
 * membresía. Solo el propietario los gestiona; el administrador únicamente
 * lee los activos para elegirlos al vender.
 */
const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const sellerNotFound = () => ({ status: 404, message: 'Vendedor no encontrado', data: null }) as const;

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return { status: 409, message: 'Ya existe un vendedor con ese nombre', data: null } as const;
  }
  return internalError();
};

/** Live seller of the actor's organization, or null. */
const findSeller = (organizationId: string, sellerId: string) =>
  prisma.seller.findFirst({
    where: { id: sellerId, organizationId, isDeleted: false },
    select: { id: true },
  });

// ===========================
// SELLER ACTIONS
// ===========================

// CREATE (solo propietario)
export const createSeller = async (
  input: CreateSellerInput
): Promise<ActionResponse<Seller | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createSellerInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const seller = await prisma.seller.create({
      data: { organizationId: actor.organizationId, name: parsed.data.name },
    });

    return { status: 201, message: 'Vendedor creado exitosamente', data: seller };
  } catch (error) {
    return handleError(error, 'creando vendedor');
  }
};

// GET MANY (solo propietario: pantalla de gestión, incluye inactivos)
export const getSellers = async (
  filters?: SellerFiltersInput,
  pagination?: PaginationInput
): Promise<ActionResponse<{ sellers: Seller[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedFilters = sellerFiltersSchema.safeParse(filters);
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedFilters.success || !parsedPagination.success) return invalidInput();

    const f = parsedFilters.data;
    const whereClause: Prisma.SellerWhereInput = {
      organizationId: actor.organizationId,
      isDeleted: false,
    };
    if (f?.isActive !== undefined) whereClause.isActive = f.isActive;
    if (f?.search) whereClause.name = { contains: f.search, mode: 'insensitive' };

    const page = parsedPagination.data?.page ?? 1;
    const limit = parsedPagination.data?.limit ?? 200;
    const [total, sellers] = await Promise.all([
      prisma.seller.count({ where: whereClause }),
      prisma.seller.findMany({
        where: whereClause,
        orderBy: { name: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return { status: 200, message: 'Vendedores obtenidos exitosamente', data: { sellers, total } };
  } catch (error) {
    return handleError(error, 'obteniendo vendedores');
  }
};

// GET ACTIVE (propietario y administrador: selector de la venta)
export const getActiveSellers = async (): Promise<ActionResponse<Seller[] | null>> => {
  try {
    const actor = await requireActor();
    const sellers = await prisma.seller.findMany({
      where: { organizationId: actor.organizationId, isActive: true, isDeleted: false },
      orderBy: { name: 'asc' },
    });
    return { status: 200, message: 'Vendedores activos obtenidos exitosamente', data: sellers };
  } catch (error) {
    return handleError(error, 'obteniendo vendedores activos');
  }
};

// UPDATE / ACTIVATE / DEACTIVATE (solo propietario)
export const updateSeller = async (
  sellerId: string,
  input: UpdateSellerInput
): Promise<ActionResponse<Seller | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(sellerId);
    if (!id.success) return invalidInput('ID de vendedor es requerido');
    const parsed = updateSellerInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const existing = await findSeller(actor.organizationId, id.data);
    if (!existing) return sellerNotFound();

    const seller = await prisma.seller.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });

    return { status: 200, message: 'Vendedor actualizado exitosamente', data: seller };
  } catch (error) {
    return handleError(error, 'actualizando vendedor');
  }
};
