import bcrypt from 'bcrypt';
import type { Organization, Prisma, PrismaClient, Store, User } from '../../generated/prisma/client.js';
import { MembershipRole, MembershipStatus } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';
import { validatePassword } from '../../domain/validation.js';
import { revokeAssistantConnections } from '../auth/assistant-connections.js';
import { audit } from './audit.js';
import { systemDb } from './db.js';
import { syncOwnSellerName } from './own-seller.js';
import { findAssignableStore, STORE_NOT_AVAILABLE_MESSAGE } from './stores.js';
import { isUniqueViolation } from './unique-violation.js';

/**
 * Users and memberships (#355), shared by the web and the API (ADR 0002).
 * `users` is a global identity; role and store live on the membership of each
 * organization. Rules:
 * - only the OWNER manages people, and only those of their own organization:
 *   a person of another one does not exist (404);
 * - an administrator is never left without a store (#410);
 * - an owner does not take their own role away, and does not change the role
 *   of, deactivate, remove or change the password of another owner (#193, #183);
 * - the identity (name, email, avatar, password, active switch, deletion) is
 *   global: it is not changed for a person who also belongs to another
 *   organization, since that would change them there too (409);
 * - changing the password closes every session of the person (#176);
 * - the baja (soft delete) checks sales and stock movements first, and in one
 *   transaction deactivates the linked seller (#90), closes the sessions and
 *   revokes the assistant connections in the organization (#336);
 * - restoring brings the person and their seller back, not their assistants;
 * - the baja and the restoring are audited (#402).
 */
export const USER_NOT_FOUND_MESSAGE = 'Usuario no encontrado';
const OTHER_OWNER_MESSAGE = 'No puedes cambiar el rol, desactivar ni eliminar a otro propietario';
const OWNER_PASSWORD_MESSAGE = 'La contraseña de un propietario no se puede cambiar desde Usuarios';
const SHARED_IDENTITY_MESSAGE =
  'El usuario pertenece también a otra organización y no se puede modificar desde aquí';
const DUPLICATE_EMAIL_MESSAGE = 'Ya existe un usuario con ese email';
const ADMIN_NEEDS_STORE_MESSAGE = 'Un administrador no puede quedar sin tienda';

const notFound = () => new RuleError('NOT_FOUND', USER_NOT_FOUND_MESSAGE);

/** What the web shows of a person: the user with the membership of the actor's organization. */
export type UserWithTenancy = User & {
  role: MembershipRole | null;
  organizationId: string | null;
  storeId: string | null;
  organization: Organization | null;
  store: Store | null;
};

/** Where a person stands in the organization. */
export type MemberStatus = 'ACTIVE' | 'INACTIVE' | 'DELETED';

export const memberStatusOf = (user: Pick<UserWithTenancy, 'isActive' | 'isDeleted'>): MemberStatus =>
  user.isDeleted ? 'DELETED' : user.isActive ? 'ACTIVE' : 'INACTIVE';

/**
 * The membership of the organization (the oldest), deleted ones only when
 * `includeDeleted`. Whatever its status (#402): an INVITED or REVOKED owner is
 * still shown as an owner.
 */
const orgMembershipInclude = (organizationId: string, includeDeleted = false) => ({
  where: { organizationId, ...(includeDeleted ? {} : { deletedAt: null }) },
  orderBy: { createdAt: 'asc' as const },
  take: 1,
  include: { organization: true, defaultStore: true },
});

type UserWithMemberships = User & {
  memberships: Array<{
    role: MembershipRole;
    organizationId: string;
    defaultStoreId: string | null;
    organization: Organization;
    defaultStore: Store | null;
  }>;
};

const composeUser = (user: UserWithMemberships): UserWithTenancy => {
  const membership = user.memberships[0] ?? null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    emailVerified: user.emailVerified,
    isActive: user.isActive,
    isDeleted: user.isDeleted,
    deletedAt: user.deletedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
    passwordChangedAt: user.passwordChangedAt,
    role: membership?.role ?? null,
    organizationId: membership?.organizationId ?? null,
    storeId: membership?.defaultStoreId ?? null,
    organization: membership?.organization ?? null,
    store: membership?.defaultStore ?? null,
  };
};

type UsersDb = Pick<PrismaClient, 'user' | 'membership' | 'store' | '$transaction'>;

/** A person of the actor's organization; one of another organization does not exist. */
const findOrgUser = (
  db: Pick<PrismaClient, 'user'>,
  userId: string,
  organizationId: string,
  { deleted = false }: { deleted?: boolean } = {},
) =>
  db.user.findFirst({
    where: {
      id: userId,
      ...(deleted ? { isDeleted: true } : { isDeleted: false }),
      memberships: { some: { organizationId, deletedAt: deleted ? { not: null } : null } },
    },
    include: { memberships: orgMembershipInclude(organizationId, deleted) },
  });

async function requireOrgUser(db: Pick<PrismaClient, 'user'>, actor: Actor, userId: string) {
  const user = await findOrgUser(db, userId, actor.organizationId);
  if (!user) throw notFound();
  return user;
}

/** Read with `systemDb`: the memberships of other organizations are not the tenant's. */
const belongsToAnotherOrg = async (userId: string, organizationId: string) =>
  (await systemDb.membership.count({
    where: { userId, organizationId: { not: organizationId }, deletedAt: null },
  })) > 0;

const assertOwnIdentity = async (userId: string, organizationId: string) => {
  if (await belongsToAnotherOrg(userId, organizationId)) throw new RuleError('CONFLICT', SHARED_IDENTITY_MESSAGE);
};

/** Whatever the membership status, deleted included: that owner is still an owner. */
const isOrgOwner = async (db: Pick<PrismaClient, 'membership'>, userId: string, organizationId: string) =>
  (await db.membership.findFirst({
    where: { userId, organizationId, role: MembershipRole.OWNER },
    select: { id: true },
  })) !== null;

export interface MemberFilters {
  search?: string | undefined;
  role?: MembershipRole | undefined;
  storeId?: string | undefined;
  isActive?: boolean | undefined;
}

function memberWhere(actor: Actor, filters: MemberFilters, deleted: boolean | 'any'): Prisma.UserWhereInput {
  const membership: Prisma.MembershipWhereInput = {
    organizationId: actor.organizationId,
    ...(deleted === 'any' ? {} : deleted ? { deletedAt: { not: null } } : { deletedAt: null, status: MembershipStatus.ACTIVE }),
    ...(filters.role ? { role: filters.role } : {}),
    ...(filters.storeId ? { defaultStoreId: filters.storeId } : {}),
  };
  const where: Prisma.UserWhereInput = { memberships: { some: membership } };
  if (deleted !== 'any') where.isDeleted = deleted;
  if (filters.isActive !== undefined) where.isActive = filters.isActive;
  const { search } = filters;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ];
  }
  return where;
}

/** The people of the organization as the web reads them: newest first. */
export async function findMembers(
  db: Pick<PrismaClient, 'user'>,
  actor: Actor,
  filters: MemberFilters,
  { includeDeleted = false }: { includeDeleted?: boolean } = {},
): Promise<UserWithTenancy[]> {
  assertOwner(actor);
  const users = await db.user.findMany({
    where: memberWhere(actor, filters, includeDeleted ? 'any' : false),
    include: { memberships: orgMembershipInclude(actor.organizationId, includeDeleted) },
    orderBy: { createdAt: 'desc' },
  });
  return users.map(composeUser);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** People after the cursor's `[name, id]`: the list is ordered by them. */
function afterCursor(cursor: string | undefined): Prisma.UserWhereInput {
  if (!cursor) return {};
  const [name = '', id = ''] = decodeCursor(cursor, 2);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
}

/**
 * One page of the people of the organization, by name and id. Without
 * `status`, those with access or deactivated; `deleted`, those given a baja.
 */
export async function listMembers(
  db: Pick<PrismaClient, 'user'>,
  actor: Actor,
  { status, ...filters }: Omit<MemberFilters, 'isActive'> & { status?: 'active' | 'inactive' | 'deleted' | undefined },
  page: PageRequest,
): Promise<Page<UserWithTenancy>> {
  assertOwner(actor);
  const deleted = status === 'deleted';
  const isActive = status === 'active' ? true : status === 'inactive' ? false : undefined;
  const rows = await db.user.findMany({
    where: { AND: [memberWhere(actor, { ...filters, isActive }, deleted), afterCursor(page.cursor)] },
    include: { memberships: orgMembershipInclude(actor.organizationId, deleted) },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: page.limit + 1,
  });
  return toPage(rows, page, (row) => [row.name, row.id], composeUser);
}

/** A person of the organization. The ADMIN only sees themself (the web's profile). */
export async function getMember(db: Pick<PrismaClient, 'user'>, actor: Actor, userId: string): Promise<UserWithTenancy> {
  if (actor.role !== MembershipRole.OWNER && userId !== actor.userId) throw notFound();
  return composeUser(await requireOrgUser(db, actor, userId));
}

export interface MemberChanges {
  name?: string | undefined;
  email?: string | undefined;
  image?: string | null | undefined;
  isActive?: boolean | undefined;
  password?: string | undefined;
  role?: MembershipRole | undefined;
  /** `null` leaves the membership without a store; only an owner's. */
  storeId?: string | null | undefined;
}

/** Audit row of a role change (#27), read before writing the new role. */
async function auditRoleChange(tx: Prisma.TransactionClient, actor: Actor, userId: string, role: MembershipRole) {
  const membership = await tx.membership.findFirst({
    where: { userId, organizationId: actor.organizationId, deletedAt: null },
    select: { role: true },
  });
  if (!membership || membership.role === role) return;
  await audit(tx, actor, 'user.role_changed', {
    targetType: 'user',
    targetId: userId,
    oldValues: { role: membership.role },
    newValues: { role },
  });
}

/** Audit row of a baja or its undo (#402), with the role the person has in the organization. */
const auditLifecycle = (
  tx: Prisma.TransactionClient,
  actor: Actor,
  event: 'user.removed' | 'user.restored',
  user: UserWithMemberships,
) => {
  const membership = user.memberships[0];
  return audit(tx, actor, event, {
    targetType: 'user',
    targetId: user.id,
    storeId: membership?.defaultStoreId ?? null,
    newValues: { role: membership?.role ?? null },
  });
};

/**
 * Edits a person: identity fields on the user, role and store on the
 * membership of the organization. A password closes all their sessions.
 */
export async function updateMember(
  db: UsersDb,
  actor: Actor,
  userId: string,
  changes: MemberChanges,
): Promise<UserWithTenancy> {
  assertOwner(actor);
  const existing = await requireOrgUser(db, actor, userId);
  const { organizationId } = actor;

  const isSelf = userId === actor.userId;
  if (isSelf && changes.role !== undefined && changes.role !== MembershipRole.OWNER) {
    throw new RuleError('INVALID', 'No puedes quitarte el rol de propietario');
  }
  if (isSelf && changes.isActive === false) {
    throw new RuleError('INVALID', 'No puedes desactivar tu propio usuario');
  }

  // The e-mail is what the other owner signs in with: changing it deactivates them.
  const restrictsOtherOwner =
    !isSelf &&
    ((changes.role !== undefined && changes.role !== MembershipRole.OWNER) ||
      changes.isActive === false ||
      (changes.email !== undefined && changes.email !== existing.email));
  if (restrictsOtherOwner && (await isOrgOwner(db, userId, organizationId))) {
    throw new RuleError('FORBIDDEN', OTHER_OWNER_MESSAGE);
  }
  // #183: a password change closes the sessions, so between owners it would take the account over.
  if (changes.password !== undefined && (await isOrgOwner(db, userId, organizationId))) {
    throw new RuleError('FORBIDDEN', OWNER_PASSWORD_MESSAGE);
  }
  if (changes.password !== undefined) {
    const policy = validatePassword(changes.password);
    if (!policy.valid) throw new RuleError('INVALID', policy.errors[0] ?? 'Contraseña inválida');
  }

  const changesIdentity =
    (changes.name !== undefined && changes.name !== existing.name) ||
    (changes.email !== undefined && changes.email !== existing.email) ||
    (changes.image !== undefined && changes.image !== existing.image) ||
    changes.password !== undefined ||
    (changes.isActive !== undefined && changes.isActive !== existing.isActive);
  if (changesIdentity) await assertOwnIdentity(userId, organizationId);

  if (changes.email !== undefined && changes.email !== existing.email) {
    const taken = await db.user.findFirst({
      where: { email: changes.email, isDeleted: false, id: { not: userId } },
      select: { id: true },
    });
    if (taken) throw new RuleError('CONFLICT', DUPLICATE_EMAIL_MESSAGE);
  }

  // Several administrators may share a store (#89).
  const membership = existing.memberships[0] ?? null;
  // #410: an administrator always works in a store.
  if (changes.storeId === null && (changes.role ?? membership?.role) === MembershipRole.ADMIN) {
    throw new RuleError('INVALID', ADMIN_NEEDS_STORE_MESSAGE);
  }
  if (changes.storeId && changes.storeId !== membership?.defaultStoreId) {
    if (!(await findAssignableStore(db, changes.storeId, organizationId))) {
      throw new RuleError('INVALID', STORE_NOT_AVAILABLE_MESSAGE);
    }
  }

  // Hashed before the transaction: bcrypt is slow on purpose.
  const passwordHash = changes.password !== undefined ? await bcrypt.hash(changes.password, 12) : null;

  try {
    const updated = await db.$transaction(async (tx) => {
      const now = new Date();
      const userChanges: Prisma.UserUpdateInput = { updatedAt: now };
      if (changes.name !== undefined) userChanges.name = changes.name;
      if (changes.email !== undefined) userChanges.email = changes.email;
      if (changes.image !== undefined) userChanges.image = changes.image;
      if (changes.isActive !== undefined) userChanges.isActive = changes.isActive;
      if (passwordHash !== null) {
        // #69: Better Auth reads the password from the credential account.
        await tx.account.upsert({
          where: { providerId_accountId: { providerId: 'credential', accountId: userId } },
          create: { userId, providerId: 'credential', accountId: userId, password: passwordHash },
          update: { password: passwordHash },
        });
        userChanges.passwordChangedAt = now;
        // #176: whoever was signed in with the old password is out at once.
        const { count } = await tx.session.deleteMany({ where: { userId } });
        // Never the password nor its hash.
        await audit(tx, actor, 'user.password_changed', {
          targetType: 'user',
          targetId: userId,
          newValues: { closedSessions: count },
        });
      }
      await tx.user.update({ where: { id: userId }, data: userChanges });

      // #75: the account-linked seller follows the user's name.
      if (changes.name !== undefined) {
        await syncOwnSellerName(tx, { organizationId, userId, name: changes.name });
      }
      if (changes.role !== undefined) await auditRoleChange(tx, actor, userId, changes.role);
      if (changes.role !== undefined || changes.storeId !== undefined) {
        await tx.membership.updateMany({
          where: { userId, organizationId, deletedAt: null },
          data: {
            ...(changes.role !== undefined ? { role: changes.role } : {}),
            ...(changes.storeId !== undefined ? { defaultStoreId: changes.storeId } : {}),
          },
        });
      }
      return tx.user.findUniqueOrThrow({
        where: { id: userId },
        include: { memberships: orgMembershipInclude(organizationId) },
      });
    });
    return composeUser(updated);
  } catch (error) {
    if (isUniqueViolation(error)) throw new RuleError('CONFLICT', DUPLICATE_EMAIL_MESSAGE);
    throw error;
  }
}

/** Changes the password of a person and closes all their sessions (#176, #183). */
export async function changeMemberPassword(db: UsersDb, actor: Actor, userId: string, password: string): Promise<void> {
  await updateMember(db, actor, userId, { password });
}

/** The web's switch: activates or deactivates the account (global, so only of a single-organization person). */
export async function setMemberActive(
  db: UsersDb,
  actor: Actor,
  userId: string,
  isActive: boolean,
): Promise<UserWithTenancy> {
  assertOwner(actor);
  if (userId === actor.userId) throw new RuleError('INVALID', 'No puedes cambiar el estado de tu propio usuario');
  await requireOrgUser(db, actor, userId);
  if (!isActive && (await isOrgOwner(db, userId, actor.organizationId))) {
    throw new RuleError('FORBIDDEN', OTHER_OWNER_MESSAGE);
  }
  await assertOwnIdentity(userId, actor.organizationId);
  const updated = await db.user.update({
    where: { id: userId },
    data: { isActive, updatedAt: new Date() },
    include: { memberships: orgMembershipInclude(actor.organizationId) },
  });
  return composeUser(updated);
}

type MembershipLifecycleDb = Pick<
  Prisma.TransactionClient,
  'user' | 'membership' | 'seller' | 'session' | 'oauthConsent' | 'oauthRefreshToken' | 'oauthAccessToken'
>;

/**
 * The writes of a baja (#90), inside the caller's transaction: the user and
 * their membership are marked deleted, the linked seller is deactivated (never
 * deleted: its sales and name stay), their sessions are closed and their
 * assistant connections in the organization revoked (#336).
 */
export async function softDeleteMember(
  db: MembershipLifecycleDb,
  input: { userId: string; organizationId: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  await db.user.update({
    where: { id: input.userId },
    data: { isDeleted: true, deletedAt: now, isActive: false, updatedAt: now },
  });
  await db.membership.updateMany({
    where: { userId: input.userId, organizationId: input.organizationId, deletedAt: null },
    data: { deletedAt: now },
  });
  await db.seller.updateMany({
    where: { organizationId: input.organizationId, userId: input.userId, isDeleted: false },
    data: { isActive: false },
  });
  // Only a single-organization person gets a baja: their sessions are all of this one.
  await db.session.deleteMany({ where: { userId: input.userId } });
  await revokeAssistantConnections(db, input);
}

/**
 * Baja of a person of the organization. Rejected for oneself, another owner,
 * a person of several organizations and anyone with sales or stock movements.
 */
export async function removeMember(db: UsersDb, actor: Actor, userId: string): Promise<UserWithTenancy> {
  assertOwner(actor);
  if (userId === actor.userId) throw new RuleError('INVALID', 'No puedes eliminar tu propio usuario');
  const existing = await requireOrgUser(db, actor, userId);
  if (await isOrgOwner(db, userId, actor.organizationId)) throw new RuleError('FORBIDDEN', OTHER_OWNER_MESSAGE);

  const sales = await systemDb.sale.count({ where: { userId } });
  const movements = await systemDb.stockMovement.count({ where: { userId } });
  if (sales + movements > 0) {
    throw new RuleError(
      'CONFLICT',
      `No se puede eliminar el usuario. Tiene ${sales + movements} transacción(es) asociada(s)`,
    );
  }

  const removed = await db.$transaction(async (tx) => {
    // #402: a new membership (an accepted invitation) references this row, so it
    // either committed before the lock, and the check sees it, or waits for the baja.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    await assertOwnIdentity(userId, actor.organizationId);
    await softDeleteMember(tx, { userId, organizationId: actor.organizationId });
    await auditLifecycle(tx, actor, 'user.removed', existing);
    return tx.user.findUniqueOrThrow({
      where: { id: userId },
      include: { memberships: orgMembershipInclude(actor.organizationId, true) },
    });
  });
  return composeUser(removed);
}

/**
 * Undoes a baja: the person, their membership and their linked seller are
 * active again. Their assistants are not: they connect again.
 */
export async function restoreMember(db: UsersDb, actor: Actor, userId: string): Promise<UserWithTenancy> {
  assertOwner(actor);
  const { organizationId } = actor;
  const existing = await findOrgUser(db, userId, organizationId, { deleted: true });
  if (!existing) throw notFound();
  await assertOwnIdentity(userId, organizationId);
  const taken = await db.user.findFirst({
    where: { email: existing.email, isDeleted: false, id: { not: userId } },
    select: { id: true },
  });
  if (taken) throw new RuleError('CONFLICT', DUPLICATE_EMAIL_MESSAGE);

  try {
    const restored = await db.$transaction(async (tx) => {
      const now = new Date();
      await tx.user.update({
        where: { id: userId },
        data: { isDeleted: false, deletedAt: null, isActive: true, updatedAt: now },
      });
      await tx.membership.updateMany({
        where: { userId, organizationId, deletedAt: { not: null } },
        data: { deletedAt: null },
      });
      await tx.seller.updateMany({
        where: { organizationId, userId, isDeleted: false },
        data: { isActive: true },
      });
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        include: { memberships: orgMembershipInclude(organizationId) },
      });
      await auditLifecycle(tx, actor, 'user.restored', user);
      return user;
    });
    return composeUser(restored);
  } catch (error) {
    if (isUniqueViolation(error)) throw new RuleError('CONFLICT', DUPLICATE_EMAIL_MESSAGE);
    throw error;
  }
}
