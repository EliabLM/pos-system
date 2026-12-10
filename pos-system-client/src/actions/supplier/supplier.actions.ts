'use server';

import { MembershipRole, Prisma, Supplier } from '@pos/core/prisma/client';
import { RuleError } from '@pos/core/errors';
import {
  createSupplier as createSupplierRecord,
  deleteSupplier,
  findSuppliers,
  toggleSupplierActive,
  updateSupplier as updateSupplierRecord,
  SUPPLIER_NOT_FOUND_MESSAGE,
} from '@pos/core/suppliers';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import { firstIssue, idSchema, internalError, invalidInput, paginationSchema, type PaginationInput } from '../common.schemas';
import { ruleErrorResponse } from '../transaction-errors';
import {
  createSupplierInputSchema,
  supplierFiltersSchema,
  updateSupplierInputSchema,
  type CreateSupplierInput,
  type SupplierFiltersInput,
  type UpdateSupplierInput,
} from './supplier.schemas';

// Suppliers and purchases are administration only (lib/rbac.ts). The rules of
// the suppliers live in `@pos/core/suppliers`.
const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const supplierNotFound = () => ({ status: 404, message: SUPPLIER_NOT_FOUND_MESSAGE, data: null }) as const;
const invalidSupplierId = () => invalidInput('ID de proveedor es requerido');

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return { status: 409, message: 'Ya existe un proveedor con esos datos únicos', data: null } as const;
    }
    if (error.code === 'P2025') return supplierNotFound();
  }
  return internalError();
};

// ===========================
// SUPPLIER ACTIONS
// ===========================

// CREATE
export const createSupplier = async (input: CreateSupplierInput): Promise<ActionResponse<Supplier | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createSupplierInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const newSupplier = await createSupplierRecord(prisma, actor, parsed.data);

    return { status: 201, message: 'Proveedor creado exitosamente', data: serializeDecimals(newSupplier) };
  } catch (error) {
    return handleError(error, 'creating supplier');
  }
};

// GET MANY
export const getSuppliers = async (
  filters?: SupplierFiltersInput,
  includeDeleted: boolean = false,
  pagination?: PaginationInput
): Promise<ActionResponse<{ suppliers: Supplier[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedFilters = supplierFiltersSchema.safeParse(filters);
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedFilters.success || !parsedPagination.success) return invalidInput();

    const { suppliers, total } = await findSuppliers(prisma, actor, parsedFilters.data ?? {}, {
      page: parsedPagination.data?.page ?? 1,
      limit: parsedPagination.data?.limit ?? 50,
      includeDeleted: includeDeleted === true,
    });

    return {
      status: 200,
      message: 'Proveedores obtenidos exitosamente',
      data: { suppliers: serializeDecimals(suppliers), total },
    };
  } catch (error) {
    return handleError(error, 'fetching suppliers');
  }
};

// UPDATE
export const updateSupplier = async (
  supplierId: string,
  input: UpdateSupplierInput
): Promise<ActionResponse<Supplier | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(supplierId);
    if (!id.success) return invalidSupplierId();
    const parsed = updateSupplierInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const updatedSupplier = await updateSupplierRecord(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Proveedor actualizado exitosamente', data: serializeDecimals(updatedSupplier) };
  } catch (error) {
    return handleError(error, 'updating supplier');
  }
};

// SOFT DELETE
export const softDeleteSupplier = async (supplierId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(supplierId);
    if (!id.success) return invalidSupplierId();

    await deleteSupplier(prisma, actor, id.data);

    return { status: 200, message: 'Proveedor eliminado exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'deleting supplier');
  }
};

// TOGGLE ACTIVE STATUS
export const toggleSupplierActiveStatus = async (supplierId: string): Promise<ActionResponse<Supplier | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(supplierId);
    if (!id.success) return invalidSupplierId();

    const updatedSupplier = await toggleSupplierActive(prisma, actor, id.data);

    return {
      status: 200,
      message: `Proveedor ${updatedSupplier.isActive ? 'activado' : 'desactivado'} exitosamente`,
      data: serializeDecimals(updatedSupplier),
    };
  } catch (error) {
    return handleError(error, 'toggling supplier status');
  }
};

// ===========================
// ANALYTICS AND REPORTS
// ===========================

/** Live supplier of the organization, or null. */
const findOrgSupplier = (organizationId: string, supplierId: string) =>
  prisma.supplier.findFirst({ where: { id: supplierId, organizationId, isDeleted: false }, select: { id: true } });

// PURCHASE HISTORY
export const getSupplierPurchaseHistory = async (
  supplierId: string,
  pagination?: PaginationInput
): Promise<ActionResponse<{ purchases: unknown[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(supplierId);
    if (!id.success) return invalidSupplierId();
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedPagination.success) return invalidInput();

    if (!(await findOrgSupplier(actor.organizationId, id.data))) return supplierNotFound();

    const page = parsedPagination.data?.page ?? 1;
    const limit = parsedPagination.data?.limit ?? 20;
    const where = { supplierId: id.data, organizationId: actor.organizationId, isDeleted: false };

    const [total, purchases] = await Promise.all([
      prisma.purchase.count({ where }),
      prisma.purchase.findMany({
        where,
        include: {
          purchaseItems: {
            where: { isDeleted: false },
            include: { product: { select: { id: true, name: true, image: true } } },
          },
        },
        orderBy: [{ purchaseDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      status: 200,
      message: 'Historial de compras obtenido exitosamente',
      data: { purchases: serializeDecimals(purchases), total },
    };
  } catch (error) {
    return handleError(error, 'fetching supplier purchase history');
  }
};

// STATISTICS
export const getSupplierStatistics = async (
  supplierId: string
): Promise<
  ActionResponse<{
    totalPurchases: number;
    totalSpent: number;
    averagePurchase: number;
    lastPurchaseDate: Date | null;
  } | null>
> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(supplierId);
    if (!id.success) return invalidSupplierId();

    if (!(await findOrgSupplier(actor.organizationId, id.data))) return supplierNotFound();

    const where = {
      supplierId: id.data,
      organizationId: actor.organizationId,
      isDeleted: false,
      status: { not: 'CANCELLED' as const },
    };

    const [purchaseStats, lastPurchase] = await Promise.all([
      prisma.purchase.aggregate({
        where,
        _count: { id: true },
        _sum: { total: true },
        _avg: { total: true },
      }),
      prisma.purchase.findFirst({ where, orderBy: { purchaseDate: 'desc' }, select: { purchaseDate: true } }),
    ]);

    return {
      status: 200,
      message: 'Estadísticas del proveedor obtenidas exitosamente',
      data: {
        totalPurchases: purchaseStats._count.id,
        totalSpent: Number(purchaseStats._sum.total ?? 0),
        averagePurchase: Number(purchaseStats._avg.total ?? 0),
        lastPurchaseDate: lastPurchase?.purchaseDate || null,
      },
    };
  } catch (error) {
    return handleError(error, 'fetching supplier statistics');
  }
};
