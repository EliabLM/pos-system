import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PrismaClient } from '@/generated/prisma';
import { auth } from './better-auth';

/**
 * CC-POS-11 (#19): Better Auth over the real tables (users, sessions,
 * accounts) with the Prisma adapter, the migration and its trigger. Runs in CI
 * on the migrated and seeded throwaway database (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = new PrismaClient();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-19-${Date.now()}`;
const PASSWORD = 'Registro#2026';
const createdEmails: string[] = [];
let ipCounter = 0;

after(async () => {
  // #75: invitations create the member's own seller (FK RESTRICT on users).
  const createdUsers = await db.user.findMany({
    where: { email: { in: createdEmails } },
    select: { id: true },
  });
  await db.seller.deleteMany({ where: { userId: { in: createdUsers.map((user) => user.id) } } });
  await db.invitation.deleteMany({ where: { email: { in: createdEmails } } });
  await db.user.deleteMany({ where: { email: { in: createdEmails } } });
  await db.$disconnect();
});

async function call(path: string, { body, cookie, method = 'POST' }: { body?: unknown; cookie?: string; method?: string } = {}) {
  const headers = new Headers({ origin: BASE_URL, 'x-forwarded-for': `10.19.0.${++ipCounter}` });
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (cookie) headers.set('cookie', cookie);
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
  );
  const text = await res.text();
  return {
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown> | null) : null,
    cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '),
  };
}

async function signUp(label: string) {
  const email = `${TAG}-${label}@pos.test`;
  createdEmails.push(email);
  const res = await call('/sign-up/email', { body: { name: 'Prueba CI', email, password: PASSWORD } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const user = await db.user.findFirstOrThrow({ where: { email } });
  return { ...res, email, user };
}

const sessionOf = async (cookie: string) => (await call('/get-session', { method: 'GET', cookie })).json;

test('usuario del seed (hash bcrypt copiado por el trigger) inicia sesión y su sesión queda en BD', async () => {
  const admin = await db.user.findFirstOrThrow({ where: { email: 'propietario@pos.test', isDeleted: false } });
  const res = await call('/sign-in/email', { body: { email: 'propietario@pos.test', password: 'Propietario123!' } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const session = await db.session.findFirstOrThrow({ where: { userId: admin.id, token: { not: null } }, orderBy: { createdAt: 'desc' } });
  assert.ok(session.expiresAt > new Date());
  assert.ok((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).lastLoginAt);
  await call('/sign-out', { cookie: res.cookie, body: {} });
});

test('registro: usuario con id UUIDv7, cuenta credential, sesión y sin membresía', async () => {
  const { user } = await signUp('registro');
  assert.match(user.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7/);
  assert.equal(user.isActive, true);
  assert.equal(user.isDeleted, false);
  const account = await db.account.findFirstOrThrow({ where: { userId: user.id, providerId: 'credential' } });
  assert.match(account.password ?? '', /^\$2[ab]\$12\$/);
  assert.equal(await db.session.count({ where: { userId: user.id } }), 1);
  assert.equal(await db.membership.count({ where: { userId: user.id } }), 0);
});

test('cerrar sesión borra la fila de sessions: la cookie anterior ya no autentica', async () => {
  const { cookie, user } = await signUp('logout');
  assert.ok(await sessionOf(cookie));
  assert.equal((await call('/sign-out', { cookie, body: {} })).status, 200);
  assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
  assert.equal(await sessionOf(cookie), null);
});

test('revocar la sesión en BD: la siguiente petición no está autenticada', async () => {
  const { cookie, user } = await signUp('revocada');
  await db.session.deleteMany({ where: { userId: user.id } });
  assert.equal(await sessionOf(cookie), null);
});

test('usuario desactivado o eliminado: no inicia sesión ni crea sesión', async () => {
  const { user, email } = await signUp('inactivo');
  await db.session.deleteMany({ where: { userId: user.id } });

  await db.user.update({ where: { id: user.id }, data: { isActive: false } });
  const inactive = await call('/sign-in/email', { body: { email, password: PASSWORD } });
  assert.equal(inactive.status, 403);

  await db.user.update({ where: { id: user.id }, data: { isActive: true, isDeleted: true, deletedAt: new Date() } });
  const deleted = await call('/sign-in/email', { body: { email, password: PASSWORD } });
  assert.equal(deleted.status, 401);
  assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
});

test('la contraseña que pone el propietario (users.password_hash) es la que acepta el login', async () => {
  const { user, email } = await signUp('cambio');
  // Same write the user module does when an OWNER sets a password.
  const bcrypt = await import('bcrypt');
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash('Nueva#Clave2026', 12) } });
  assert.equal((await call('/sign-in/email', { body: { email, password: PASSWORD } })).status, 401);
  assert.equal((await call('/sign-in/email', { body: { email, password: 'Nueva#Clave2026' } })).status, 200);
});

// ---------------------------------------------------------------------------
// #20: organization plugin over organizations, memberships and invitations.
// ---------------------------------------------------------------------------

const signInAs = async (email: string, password: string) => {
  const res = await call('/sign-in/email', { body: { email, password } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.cookie;
};
const demoOrg = () => db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org' } });
const inviteAs = (cookie: string, email: string) =>
  auth.api.createInvitation({ headers: new Headers({ cookie }), body: { email, role: 'ADMIN' } });

test('al iniciar sesión, la sesión queda con la organización de su membresía activa', async () => {
  const cookie = await signInAs('propietario@pos.test', 'Propietario123!');
  const session = (await sessionOf(cookie)) as { session: { activeOrganizationId: string | null } };
  assert.equal(session.session.activeOrganizationId, (await demoOrg()).id);
  await call('/sign-out', { cookie, body: {} });
});

test('invitación real: el propietario invita, el administrador se registra con ese correo, acepta y queda ADMIN activo', async () => {
  const org = await demoOrg();
  const adminCookie = await signInAs('propietario@pos.test', 'Propietario123!');
  const email = `${TAG}-invitado@pos.test`;
  createdEmails.push(email);
  const invitation = await inviteAs(adminCookie, email);
  assert.match(invitation.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4/, 'id UUIDv4 (secreto del enlace)');
  const row = await db.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
  assert.equal(row.role, 'ADMIN');
  assert.equal(row.organizationId, org.id);

  const seller = await call('/sign-up/email', { body: { name: 'Invitado', email, password: PASSWORD } });
  const accepted = await call('/organization/accept-invitation', { cookie: seller.cookie, body: { invitationId: invitation.id } });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));

  const user = await db.user.findFirstOrThrow({ where: { email } });
  const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(membership.organizationId, org.id);
  assert.equal(membership.role, 'ADMIN');
  assert.equal(membership.status, 'ACTIVE');
  assert.ok(membership.acceptedAt);
  assert.equal(membership.invitedBy, row.inviterId);
  // #75: the accepted invitation creates the member's own seller.
  const ownSeller = await db.seller.findFirstOrThrow({
    where: { organizationId: org.id, userId: user.id, isDeleted: false },
  });
  assert.equal(ownSeller.name, 'Invitado');
  assert.equal(ownSeller.isActive, true);
  const session = (await sessionOf(seller.cookie)) as { session: { activeOrganizationId: string } };
  assert.equal(session.session.activeOrganizationId, org.id);
  assert.equal((await db.invitation.findUniqueOrThrow({ where: { id: invitation.id } })).status, 'accepted');
  await call('/sign-out', { cookie: adminCookie, body: {} });
});

test('#89: la invitación lleva la tienda elegida y al aceptar queda como defaultStoreId (varios administradores por tienda)', async () => {
  const org = await demoOrg();
  const store = await db.store.findFirstOrThrow({
    where: { organizationId: org.id, name: 'Store Central', isDeleted: false },
  });
  const ownerCookie = await signInAs('propietario@pos.test', 'Propietario123!');
  const email = `${TAG}-tienda@pos.test`;
  createdEmails.push(email);
  const invitation = await auth.api.createInvitation({
    headers: new Headers({ cookie: ownerCookie }),
    body: { email, role: 'ADMIN', organizationId: org.id, storeId: store.id },
  });
  const row = await db.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
  assert.equal(row.storeId, store.id, 'la tienda viaja con la invitación');

  const invitee = await call('/sign-up/email', { body: { name: 'Con Tienda', email, password: PASSWORD } });
  const accepted = await call('/organization/accept-invitation', {
    cookie: invitee.cookie,
    body: { invitationId: invitation.id },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));

  const user = await db.user.findFirstOrThrow({ where: { email } });
  const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(membership.defaultStoreId, store.id);
  // The seeded administrator already works in Store Central: sharing is valid.
  assert.ok(
    (await db.membership.count({
      where: { organizationId: org.id, defaultStoreId: store.id, role: 'ADMIN', deletedAt: null },
    })) >= 2,
  );
  await call('/sign-out', { cookie: ownerCookie, body: {} });
});

test('#89: una invitación antigua sin tienda se acepta y la membresía queda sin tienda (se muestra en Usuarios)', async () => {
  const ownerCookie = await signInAs('propietario@pos.test', 'Propietario123!');
  const email = `${TAG}-sin-tienda@pos.test`;
  createdEmails.push(email);
  const invitation = await inviteAs(ownerCookie, email);
  const invitee = await call('/sign-up/email', { body: { name: 'Sin Tienda', email, password: PASSWORD } });
  const accepted = await call('/organization/accept-invitation', {
    cookie: invitee.cookie,
    body: { invitationId: invitation.id },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));

  const user = await db.user.findFirstOrThrow({ where: { email } });
  const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(membership.defaultStoreId, null);
  await call('/sign-out', { cookie: ownerCookie, body: {} });
});

test('#89: una tienda de otra organización no se copia a la membresía al aceptar', async () => {
  const org = await demoOrg();
  const isolation = await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org' } });
  const foreignStore = await db.store.findFirstOrThrow({
    where: { organizationId: isolation.id, isDeleted: false },
  });
  const ownerCookie = await signInAs('propietario@pos.test', 'Propietario123!');
  const email = `${TAG}-tienda-ajena@pos.test`;
  createdEmails.push(email);
  const invitation = await auth.api.createInvitation({
    headers: new Headers({ cookie: ownerCookie }),
    body: { email, role: 'ADMIN', organizationId: org.id, storeId: foreignStore.id },
  });
  const invitee = await call('/sign-up/email', { body: { name: 'Tienda Ajena', email, password: PASSWORD } });
  const accepted = await call('/organization/accept-invitation', {
    cookie: invitee.cookie,
    body: { invitationId: invitation.id },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));

  const user = await db.user.findFirstOrThrow({ where: { email } });
  const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(membership.organizationId, org.id);
  assert.equal(membership.defaultStoreId, null, 'una tienda de otra organización no se asigna');
  await call('/sign-out', { cookie: ownerCookie, body: {} });
});

test('reparación: un miembro ACTIVE sin vendedor propio lo recupera al iniciar sesión', async () => {
  const { user, email } = await signUp('reparacion');
  await db.session.deleteMany({ where: { userId: user.id } });
  const org = await demoOrg();
  const isolation = await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org' } });
  // Simulates the invitation hook failing after Better Auth created the membership.
  await db.membership.create({ data: { userId: user.id, organizationId: org.id, role: 'ADMIN', status: 'ACTIVE' } });
  await db.membership.create({ data: { userId: user.id, organizationId: isolation.id, role: 'ADMIN', status: 'INVITED' } });
  assert.equal(await db.seller.count({ where: { userId: user.id } }), 0);

  const res = await call('/sign-in/email', { body: { email, password: PASSWORD } });
  assert.equal(res.status, 200, JSON.stringify(res.json));

  const sellers = await db.seller.findMany({
    where: { userId: user.id },
    select: { organizationId: true, name: true },
  });
  assert.deepEqual(sellers, [{ organizationId: org.id, name: user.name }]);
  assert.equal(
    await db.seller.count({ where: { organizationId: isolation.id, userId: user.id } }),
    0,
    'una membresía INVITED no genera vendedor',
  );
  await call('/sign-out', { cookie: res.cookie, body: {} });
});

test('quien ya pertenece a una organización no acepta la invitación de otra', async () => {
  const isolation = await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org' } });
  const isolationAdmin = await signInAs('propietario.isolation@pos.test', 'Propietario123!');
  const invitation = await inviteAs(isolationAdmin, 'administrador@pos.test');
  const sellerCookie = await signInAs('administrador@pos.test', 'Administrador123!');
  const res = await call('/organization/accept-invitation', { cookie: sellerCookie, body: { invitationId: invitation.id } });
  assert.equal(res.status, 403);
  assert.equal(await db.membership.count({ where: { organizationId: isolation.id, user: { email: 'administrador@pos.test' } } }), 0);
  await db.invitation.delete({ where: { id: invitation.id } });
});

test('administrador con la membresía suspendida (organización activa): su propio mensaje, no el de organización desactivada', async () => {
  const { user, email } = await signUp('suspendido');
  const org = await demoOrg();
  await db.membership.create({ data: { userId: user.id, organizationId: org.id, role: 'ADMIN', status: 'REVOKED' } });
  await db.session.deleteMany({ where: { userId: user.id } });
  const res = await call('/sign-in/email', { body: { email, password: PASSWORD } });
  assert.equal(res.status, 403);
  assert.match(String(res.json?.message), /acceso .* suspendido/i);
  assert.doesNotMatch(String(res.json?.message), /organización ha sido desactivada/);
});
