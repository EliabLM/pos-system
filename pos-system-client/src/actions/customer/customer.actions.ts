'use server';

import {
  createCustomer as createCustomerRecord,
  customerWhere,
  deleteCustomer,
  toggleCustomerActive,
  updateCustomer as updateCustomerRecord,
} from '@pos/core/customers';
import { RuleError } from '@pos/core/errors';
import { Customer, MembershipRole, Prisma } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor, type Actor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import { isOverdue } from '@pos/core/sale-queries';
import { ruleErrorResponse } from '../transaction-errors';
import { firstIssue, idSchema, internalError, invalidInput, paginationSchema, type PaginationInput } from '../common.schemas';
import {
  createCustomerInputSchema,
  customerFiltersSchema,
  updateCustomerInputSchema,
  type CreateCustomerInput,
  type CustomerFiltersInput,
  type UpdateCustomerInput,
} from './customer.schemas';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const customerInclude = {
  sales: {
    where: { isDeleted: false },
    select: {
      id: true,
      saleNumber: true,
      total: true,
      status: true,
      saleDate: true,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 10,
  },
  _count: { select: { sales: true } },
} satisfies Prisma.CustomerInclude;

const includeFor = (actor: Actor) => (actor.role === MembershipRole.OWNER ? customerInclude : undefined);

const customerNotFound = () => ({ status: 404, message: 'Cliente no encontrado', data: null }) as const;
const invalidCustomerId = () => invalidInput('ID de cliente es requerido');

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return { status: 409, message: 'Ya existe un cliente con esos datos únicos', data: null } as const;
    }
    if (error.code === 'P2025') return customerNotFound();
  }
  return internalError();
};

export const createCustomer = async (input: CreateCustomerInput): Promise<ActionResponse<Customer | null>> => {
  try {
    const actor = await requireActor();
    const parsed = createCustomerInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const data = parsed.data;

    const newCustomer = await createCustomerRecord(prisma, actor, data, includeFor(actor));

    return { status: 201, message: 'Cliente creado exitosamente', data: serializeDecimals(newCustomer) };
  } catch (error) {
    return handleError(error, 'creating customer');
  }
};

export const getCustomers = async (
  filters?: CustomerFiltersInput,
  includeDeleted: boolean = false,
  pagination?: PaginationInput
): Promise<ActionResponse<{ customers: Customer[]; total: number } | null>> => {
  try {
    const actor = await requireActor();
    const parsedFilters = customerFiltersSchema.safeParse(filters);
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedFilters.success || !parsedPagination.success) return invalidInput();
    const f = parsedFilters.data;
    const whereClause = customerWhere(
      actor,
      {
        status: f?.isActive === undefined ? 'all' : f.isActive ? 'active' : 'inactive',
        search: f?.search,
        city: f?.city,
        department: f?.department,
      },
      { includeDeleted }
    );

    const page = parsedPagination.data?.page ?? 1;
    const limit = parsedPagination.data?.limit ?? 50;

    const [total, customers] = await Promise.all([
      prisma.customer.count({ where: whereClause }),
      prisma.customer.findMany({
        where: whereClause,
        include: includeFor(actor),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return { status: 200, message: 'Clientes obtenidos exitosamente', data: { customers: serializeDecimals(customers), total } };
  } catch (error) {
    return handleError(error, 'fetching customers');
  }
};

export const updateCustomer = async (
  customerId: string,
  input: UpdateCustomerInput
): Promise<ActionResponse<Customer | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(customerId);
    if (!id.success) return invalidCustomerId();
    const parsed = updateCustomerInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const data = parsed.data;

    const updatedCustomer = await updateCustomerRecord(prisma, actor, id.data, data, customerInclude);

    return { status: 200, message: 'Cliente actualizado exitosamente', data: serializeDecimals(updatedCustomer) };
  } catch (error) {
    return handleError(error, 'updating customer');
  }
};

export const softDeleteCustomer = async (customerId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(customerId);
    if (!id.success) return invalidCustomerId();

    await deleteCustomer(prisma, actor, id.data);

    return { status: 200, message: 'Cliente eliminado exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'deleting customer');
  }
};

export const toggleCustomerActiveStatus = async (customerId: string): Promise<ActionResponse<Customer | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(customerId);
    if (!id.success) return invalidCustomerId();

    const updatedCustomer = await toggleCustomerActive(prisma, actor, id.data, customerInclude);

    return {
      status: 200,
      message: `Cliente ${updatedCustomer.isActive ? 'activado' : 'desactivado'} exitosamente`,
      data: serializeDecimals(updatedCustomer),
    };
  } catch (error) {
    return handleError(error, 'toggling customer status');
  }
};

const findOrgCustomer = (organizationId: string, customerId: string) =>
  prisma.customer.findFirst({ where: { id: customerId, organizationId, isDeleted: false }, select: { id: true } });

export const getCustomerPurchaseHistory = async (
  customerId: string,
  pagination?: PaginationInput
): Promise<ActionResponse<{ sales: unknown[]; total: number } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(customerId);
    if (!id.success) return invalidCustomerId();
    const parsedPagination = paginationSchema.safeParse(pagination);
    if (!parsedPagination.success) return invalidInput();

    if (!(await findOrgCustomer(actor.organizationId, id.data))) return customerNotFound();

    const page = parsedPagination.data?.page ?? 1;
    const limit = parsedPagination.data?.limit ?? 20;
    const where = { customerId: id.data, organizationId: actor.organizationId, isDeleted: false };

    const [total, sales] = await Promise.all([
      prisma.sale.count({ where }),
      prisma.sale.findMany({
        where,
        include: {
          store: { select: { id: true, name: true } },
          saleItems: {
            where: { isDeleted: false },
            omit: { unitCost: true },
            include: { product: { select: { id: true, name: true, image: true } } },
          },
          salePayments: {
            where: { isDeleted: false },
            include: { paymentMethod: { select: { id: true, name: true, type: true } } },
          },
        },
        orderBy: [{ saleDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const history = sales.map((sale) => ({ ...sale, overdue: isOverdue(sale) }));
    return { status: 200, message: 'Historial de compras obtenido exitosamente', data: { sales: serializeDecimals(history), total } };
  } catch (error) {
    return handleError(error, 'fetching customer purchase history');
  }
};

export const getCustomerStatistics = async (
  customerId: string
): Promise<
  ActionResponse<{
    totalPurchases: number;
    totalSpent: number;
    averagePurchase: number;
    lastPurchaseDate: Date | null;
    favoriteProducts: {
      productId: string;
      productName: string;
      totalQuantity: number;
      totalSpent: number;
    }[];
  } | null>
> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(customerId);
    if (!id.success) return invalidCustomerId();
    const organizationId = actor.organizationId;

    if (!(await findOrgCustomer(organizationId, id.data))) return customerNotFound();

    const saleWhere = {
      customerId: id.data,
      organizationId,
      isDeleted: false,
      status: { not: 'CANCELLED' as const },
    };

    const [salesStats, lastSale, favoriteProductsRaw] = await Promise.all([
      prisma.sale.aggregate({
        where: saleWhere,
        _count: { id: true },
        _sum: { total: true },
        _avg: { total: true },
      }),
      prisma.sale.findFirst({ where: saleWhere, orderBy: { saleDate: 'desc' }, select: { saleDate: true } }),
      prisma.saleItem.groupBy({
        by: ['productId'],
        where: { sale: saleWhere, isDeleted: false },
        _sum: { quantity: true, subtotal: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 5,
      }),
    ]);

    const productIds = favoriteProductsRaw.map((item) => item.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, organizationId },
      select: { id: true, name: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p.name]));

    return {
      status: 200,
      message: 'Estadísticas del cliente obtenidas exitosamente',
      data: {
        totalPurchases: salesStats._count.id,
        totalSpent: Number(salesStats._sum.total ?? 0),
        averagePurchase: Number(salesStats._avg.total ?? 0),
        lastPurchaseDate: lastSale?.saleDate || null,
        favoriteProducts: favoriteProductsRaw.map((item) => ({
          productId: item.productId,
          productName: productMap.get(item.productId) || 'Producto desconocido',
          totalQuantity: item._sum.quantity || 0,
          totalSpent: Number(item._sum.subtotal ?? 0),
        })),
      },
    };
  } catch (error) {
    return handleError(error, 'fetching customer statistics');
  }
};
