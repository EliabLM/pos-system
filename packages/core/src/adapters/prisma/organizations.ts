import type { Organization, Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import type { BusinessType } from '../../domain/business-type.js';
import { RuleError } from '../../domain/errors.js';
import { INITIAL_CATALOGS, INITIAL_PAYMENT_METHODS } from '../../domain/initial-catalog.js';
import { NIT_DUPLICATE_MESSAGE, normalizeNit } from '../../domain/nit.js';
import { blankToNull } from '../../domain/optional-text.js';
import { BUSINESS_TYPE_KEY } from './business-config.js';
import { createBrand, createCategory, createPaymentMethod, createUnitMeasure } from './catalog-writes.js';
import { systemDb } from './db.js';
import { createOwnSeller } from './own-seller.js';
import { isUniqueViolation } from './unique-violation.js';
import { violatedConstraint } from './violated-constraint.js';

/**
 * A new organization (#357), shared by the onboarding of the web and the API
 * (ADR 0002). In ONE transaction: the organization, the creator's OWNER
 * membership and own seller, the giro and the initial catalogues of that giro.
 * If anything fails, nothing is left.
 *
 * It runs on `systemDb`: the organization does not exist yet and the NIT is
 * unique across all of them. The entry calls it after `requireOnboardingUser()`
 * with that user id, never one that came from the client.
 */
export interface NewOrganization {
  name: string;
  /** Stored normalized; blank or `null` = without NIT. */
  nit: string | null;
  /** The giro. `null` = none is stored and the catalogues are the shoe store's. */
  businessType: BusinessType | null;
  /** Contact e-mail; without one, the creator's. */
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
/** How long a creation waits for its turn: each one waiting holds a connection of the pool (#405). */
const TURN_TIMEOUT = '5s';

export async function createOrganization(userId: string, input: NewOrganization): Promise<Organization> {
  try {
    return await create(userId, input);
  } catch (error) {
    // Another write took the NIT after the check below: the unique index says so.
    if (takesNit(error)) throw new RuleError('CONFLICT', NIT_DUPLICATE_MESSAGE);
    if (isTransactionTimeout(error)) throw new RuleError('UNAVAILABLE', BUSY_MESSAGE);
    throw error;
  }
}

/** The index (`organizations_nit_key`) or its column, whichever the driver names. */
const takesNit = (error: unknown) =>
  isUniqueViolation(error) && /\bnit\b|organizations_nit_key/.test(violatedConstraint((error as { meta?: Record<string, unknown> }).meta));

/** Prisma's P2028: no connection of the pool came free in `maxWait`, or the transaction ran out of time. */
const isTransactionTimeout = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2028';

function create(userId: string, input: NewOrganization): Promise<Organization> {
  const nit = normalizeNit(input.nit);
  return systemDb.$transaction(
    async (tx) => {
      await takeTurn(tx);
      // The same person twice at once creates one organization, not two. Any
      // membership counts, also a suspended one (as `requireOnboardingUser()`).
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      // A baja may have committed after the session check (#411).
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
      // #75: the owner's own seller, so the quick sale can default to it.
      await createOwnSeller(tx, { organizationId: organization.id, userId, name: creator.name });
      // The creator's sessions work in the new organization (#20).
      await tx.session.updateMany({ where: { userId }, data: { activeOrganizationId: organization.id } });
      await seed(tx, { userId, organizationId: organization.id, role: 'OWNER', storeId: null }, input.businessType);
      return organization;
    },
    // The catalogues are some 60 inserts, and a creation may wait for another.
    // `maxWait` stays below the pool's own 10 s, so a full pool is always a P2028.
    { maxWait: 5_000, timeout: 20_000 },
  );
}

/**
 * One creation at a time: the NIT check and the slug the database derives from
 * the name are only safe when nobody else is inserting.
 */
async function takeTurn(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT set_config('lock_timeout', ${TURN_TIMEOUT}, true)`;
  try {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('organizations:create'))`;
  } catch (error) {
    if (isLockTimeout(error)) throw new RuleError('UNAVAILABLE', BUSY_MESSAGE);
    throw error;
  }
  // The limit is for the turn only, not for the writes that follow.
  await tx.$executeRaw`SET LOCAL lock_timeout TO DEFAULT`;
}

/** PostgreSQL's `lock_not_available` (55P03), as the driver adapter reports it on a raw query. */
const isLockTimeout = (error: unknown): boolean => {
  const { meta } = (error ?? {}) as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } };
  return meta?.driverAdapterError?.cause?.originalCode === '55P03';
};

/** The giro and its catalogues, written by the new owner with the catalogue use cases. */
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
}
