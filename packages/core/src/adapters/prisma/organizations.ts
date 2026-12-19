import type { Organization, Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import type { BusinessType } from '../../domain/business-type.js';
import { RuleError } from '../../domain/errors.js';
import { INITIAL_CATALOGS, INITIAL_EXPENSE_CATEGORIES, INITIAL_PAYMENT_METHODS } from '../../domain/initial-catalog.js';
import { NIT_DUPLICATE_MESSAGE, normalizeNit } from '../../domain/nit.js';
import { blankToNull } from '../../domain/optional-text.js';
import { BUSINESS_TYPE_KEY } from './business-config.js';
import { createBrand, createCategory, createPaymentMethod, createUnitMeasure } from './catalog-writes.js';
import { systemDb } from './db.js';
import { createOwnSeller } from './own-seller.js';
import { isUniqueViolation } from './unique-violation.js';
import { violatedConstraint } from './violated-constraint.js';

export interface NewOrganization {
  name: string;
  nit: string | null;
  businessType: BusinessType | null;
  email?: string | undefined;
  phone?: string | null | undefined;
  address?: string | null | undefined;
  city?: string | null | undefined;
  department?: string | null | undefined;
  taxId?: string | null | undefined;
}

const ALREADY_MEMBER_MESSAGE = 'El usuario ya pertenece a una organización';
const REMOVED_CREATOR_MESSAGE = 'Esta cuenta está dada de baja y no puede crear un negocio';
const BUSY_MESSAGE = 'Estamos atendiendo otros registros. Intenta de nuevo en unos segundos';
const TURN_TIMEOUT = '5s';

export async function createOrganization(userId: string, input: NewOrganization): Promise<Organization> {
  try {
    return await create(userId, input);
  } catch (error) {
    if (takesNit(error)) throw new RuleError('CONFLICT', NIT_DUPLICATE_MESSAGE);
    if (isTransactionTimeout(error)) throw new RuleError('UNAVAILABLE', BUSY_MESSAGE);
    throw error;
  }
}

const takesNit = (error: unknown) =>
  isUniqueViolation(error) && /\bnit\b|organizations_nit_key/.test(violatedConstraint((error as { meta?: Record<string, unknown> }).meta));

const isTransactionTimeout = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2028';

function create(userId: string, input: NewOrganization): Promise<Organization> {
  const nit = normalizeNit(input.nit);
  return systemDb.$transaction(
    async (tx) => {
      await takeTurn(tx);
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const creator = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true, email: true, isDeleted: true },
      });
      if (creator.isDeleted) throw new RuleError('FORBIDDEN', REMOVED_CREATOR_MESSAGE);
      if (await tx.membership.findFirst({ where: { userId, deletedAt: null }, select: { id: true } })) {
        throw new RuleError('CONFLICT', ALREADY_MEMBER_MESSAGE);
      }
      if (nit && (await tx.organization.findFirst({ where: { nit, isDeleted: false, deletedAt: null }, select: { id: true } }))) {
        throw new RuleError('CONFLICT', NIT_DUPLICATE_MESSAGE);
      }

      const organization = await tx.organization.create({
        data: {
          name: input.name,
          email: input.email ?? creator.email,
          nit,
          phone: blankToNull(input.phone) ?? null,
          address: blankToNull(input.address) ?? null,
          city: blankToNull(input.city) ?? null,
          department: blankToNull(input.department) ?? null,
          taxId: blankToNull(input.taxId) ?? null,
        },
      });
      await tx.membership.create({
        data: { userId, organizationId: organization.id, role: 'OWNER', status: 'ACTIVE', acceptedAt: new Date() },
      });
      await createOwnSeller(tx, { organizationId: organization.id, userId, name: creator.name });
      await tx.session.updateMany({ where: { userId }, data: { activeOrganizationId: organization.id } });
      await seed(tx, { userId, organizationId: organization.id, role: 'OWNER', storeId: null }, input.businessType);
      return organization;
    },
    { maxWait: 5_000, timeout: 20_000 },
  );
}

async function takeTurn(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT set_config('lock_timeout', ${TURN_TIMEOUT}, true)`;
  try {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('organizations:create'))`;
  } catch (error) {
    if (isLockTimeout(error)) throw new RuleError('UNAVAILABLE', BUSY_MESSAGE);
    throw error;
  }
  await tx.$executeRaw`SET LOCAL lock_timeout TO DEFAULT`;
}

const isLockTimeout = (error: unknown): boolean => {
  const { meta } = (error ?? {}) as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } };
  return meta?.driverAdapterError?.cause?.originalCode === '55P03';
};

async function seed(tx: Prisma.TransactionClient, owner: Actor, businessType: BusinessType | null): Promise<void> {
  if (businessType) {
    await tx.systemConfig.create({
      data: {
        organizationId: owner.organizationId,
        key: BUSINESS_TYPE_KEY,
        value: businessType,
        type: 'STRING',
        description: 'Tipo de negocio de la organización',
      },
    });
  }
  const catalog = INITIAL_CATALOGS[businessType ?? 'shoe_store'];
  for (const category of catalog.categories) await createCategory(tx, owner, category);
  for (const method of INITIAL_PAYMENT_METHODS) await createPaymentMethod(tx, owner, method);
  for (const brand of catalog.brands) await createBrand(tx, owner, brand);
  for (const unit of catalog.unitMeasures) await createUnitMeasure(tx, owner, unit);
  await tx.expenseCategory.createMany({
    data: INITIAL_EXPENSE_CATEGORIES.map((name) => ({ organizationId: owner.organizationId, name })),
  });
}
