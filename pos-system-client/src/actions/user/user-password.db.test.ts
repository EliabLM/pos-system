import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { auth } from '../../../test/api-auth';
import { updateUser } from './user.actions';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const EMAIL = `ci-69-${Date.now()}@pos.test`;
const PASSWORD = 'Invitado#2026';
let userId: string;
let ip = 0;

async function call(path: string, body: unknown, cookie?: string) {
  const headers = new Headers({
    origin: BASE_URL,
    'content-type': 'application/json',
    'x-forwarded-for': `10.69.0.${++ip}`,
  });
  if (cookie) headers.set('cookie', cookie);
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body) }),
  );
  return { status: res.status, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}

const signInStatus = async (password: string) => (await call('/sign-in/email', { email: EMAIL, password })).status;

async function openSession(password: string) {
  const signIn = await call('/sign-in/email', { email: EMAIL, password });
  assert.equal(signIn.status, 200);
  return signIn.cookie;
}

const sessionOf = (cookie: string) => auth.api.getSession({ headers: new Headers({ cookie }) });

async function actingAs<T>(email: string, password: string, run: () => Promise<T>): Promise<T> {
  const signIn = await call('/sign-in/email', { email, password });
  assert.equal(signIn.status, 200);
  const ownerHeaders = request.headers;
  request.headers = new Headers({ cookie: signIn.cookie });
  try {
    return await run();
  } finally {
    request.headers = ownerHeaders;
  }
}

before(async () => {
  const owner = await call('/sign-in/email', { email: 'propietario@pos.test', password: 'Propietario123!' });
  assert.equal(owner.status, 200);
  request.headers = new Headers({ cookie: owner.cookie });
  const invitation = await auth.api.createInvitation({
    headers: request.headers,
    body: { email: EMAIL, role: 'ADMIN' },
  });
  const invitee = await call('/sign-up/email', { name: 'Invitado 69', email: EMAIL, password: PASSWORD });
  assert.equal(invitee.status, 200);
  const accepted = await call('/organization/accept-invitation', { invitationId: invitation.id }, invitee.cookie);
  assert.equal(accepted.status, 200);
  userId = (await db.user.findFirstOrThrow({ where: { email: EMAIL } })).id;
});

after(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ targetId: userId }, { actorUserId: userId }] } });
  await db.seller.deleteMany({ where: { userId } });
  await db.invitation.deleteMany({ where: { email: EMAIL } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
});

test('el propietario cambia la contraseña de un invitado y el login acepta solo la nueva', async () => {
  const result = await updateUser(userId, { password: 'Nueva#Clave2026' });
  assert.equal(result.status, 200, result.message);

  assert.equal(await signInStatus(PASSWORD), 401);
  assert.equal(await signInStatus('Nueva#Clave2026'), 200);
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  assert.ok(user.passwordChangedAt);
  assert.equal(await db.account.count({ where: { userId, providerId: 'credential' } }), 1);
});

test('#445: quien ya tenía una contraseña muy común sigue entrando, pero nadie puede ponerla', async () => {
  const account = { userId, providerId: 'credential' };
  const { password: current } = await db.account.findFirstOrThrow({ where: account });
  await db.account.updateMany({ where: account, data: { password: await bcrypt.hash('Password123!', 12) } });

  assert.equal(await signInStatus('Password123!'), 200);
  const result = await updateUser(userId, { password: 'Password123!' });
  assert.equal(result.status, 400);
  assert.match(result.message, /muy común/);
  assert.equal(await signInStatus('Password123!'), 200);

  await db.account.updateMany({ where: account, data: { password: current } });
});

test('si el usuario no tenía cuenta credential, el cambio de contraseña la crea', async () => {
  await db.account.deleteMany({ where: { userId } });
  const result = await updateUser(userId, { password: 'Creada#Clave2026' });
  assert.equal(result.status, 200, result.message);
  assert.equal(await signInStatus('Creada#Clave2026'), 200);
});

test('#176: el cambio cierra las sesiones abiertas del vendedor y no la del propietario', async () => {
  const phone = await openSession('Creada#Clave2026');
  const laptop = await openSession('Creada#Clave2026');
  assert.ok(await sessionOf(phone));

  const result = await updateUser(userId, { password: 'Rotada#Clave2026' });
  assert.equal(result.status, 200, result.message);

  assert.equal(await db.session.count({ where: { userId } }), 0);
  assert.equal(await sessionOf(phone), null);
  assert.equal(await sessionOf(laptop), null);
  assert.ok(await auth.api.getSession({ headers: request.headers }), 'la sesión del propietario sigue');
});

test('#449: el cambio desconecta los asistentes de la persona', async () => {
  const { organizationId } = await db.membership.findFirstOrThrow({ where: { userId } });
  const clientId = `https://assistant.example.com/oauth/449-${Date.now()}.json`;
  await db.oauthClient.create({ data: { clientId, name: 'Asistente 449' } });
  try {
    const connection = { clientId, userId, referenceId: organizationId };
    await db.oauthConsent.create({ data: { ...connection, scopes: ['pos:read'], createdAt: new Date() } });
    await db.oauthRefreshToken.create({ data: { ...connection, token: `449-${userId}` } });

    const result = await updateUser(userId, { password: 'Cortada#Clave2026' });
    assert.equal(result.status, 200, result.message);

    assert.equal(await db.oauthConsent.count({ where: { userId } }), 0);
    assert.equal(await db.oauthRefreshToken.count({ where: { userId } }), 0);
  } finally {
    await db.oauthRefreshToken.deleteMany({ where: { clientId } });
    await db.oauthConsent.deleteMany({ where: { clientId } });
    await db.oauthClient.deleteMany({ where: { clientId } });
    await updateUser(userId, { password: 'Rotada#Clave2026' });
  }
});

test('#449: la web tampoco deja cambiar la contraseña por Better Auth', async () => {
  const cookie = await openSession('Rotada#Clave2026');
  const res = await call(
    '/change-password',
    { currentPassword: 'Rotada#Clave2026', newPassword: 'Propia#Clave2026' },
    cookie,
  );
  assert.equal(res.status, 404);
  assert.equal(await signInStatus('Rotada#Clave2026'), 200);
});

test('#176: editar sin contraseña conserva las sesiones del vendedor', async () => {
  const cookie = await openSession('Rotada#Clave2026');
  const result = await updateUser(userId, { name: 'Invitado 176', isActive: true });
  assert.equal(result.status, 200, result.message);
  assert.ok(await sessionOf(cookie));
});

test('#176: ni un administrador ni el propietario de otra organización cambian la contraseña', async () => {
  const cookie = await openSession('Rotada#Clave2026');
  const before = await db.account.findFirstOrThrow({ where: { userId, providerId: 'credential' } });

  for (const [email, password, status] of [
    ['administrador@pos.test', 'Administrador123!', 403],
    ['propietario.isolation@pos.test', 'Propietario123!', 404],
  ] as const) {
    const result = await actingAs(email, password, () => updateUser(userId, { password: 'Ajena#Clave2026' }));
    assert.equal(result.status, status, `${email}: ${result.message}`);
  }

  const after = await db.account.findFirstOrThrow({ where: { userId, providerId: 'credential' } });
  assert.equal(after.password, before.password);
  assert.ok(await sessionOf(cookie));
});

test('#176: si el usuario también pertenece a otra organización, no se toca su contraseña', async () => {
  const cookie = await openSession('Rotada#Clave2026');
  const other = await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org' } });
  const membership = await db.membership.create({ data: { userId, organizationId: other.id, role: 'ADMIN' } });
  try {
    const result = await updateUser(userId, { password: 'Ajena#Clave2026' });
    assert.equal(result.status, 409, result.message);
    assert.ok(await sessionOf(cookie));
    assert.equal(await signInStatus('Rotada#Clave2026'), 200);
  } finally {
    await db.membership.delete({ where: { id: membership.id } });
  }
});

test('#183: un propietario no cambia la contraseña de otro propietario', async () => {
  const cookie = await openSession('Rotada#Clave2026');
  const account = () => db.account.findFirstOrThrow({ where: { userId, providerId: 'credential' } });
  const audits = () => db.auditLog.count({ where: { targetId: userId } });
  const [accountBefore, auditsBefore] = [await account(), await audits()];
  const sessionsBefore = await db.session.count({ where: { userId } });
  await db.membership.updateMany({ where: { userId }, data: { role: 'OWNER' } });
  try {
    for (const [status, extra] of [
      ['ACTIVE', {}],
      ['ACTIVE', { role: 'ADMIN' }],
      ['REVOKED', {}],
    ] as const) {
      await db.membership.updateMany({ where: { userId }, data: { status } });
      const result = await updateUser(userId, { password: 'Ajena#Clave2026', ...extra });
      assert.equal(result.status, 403, `${status} ${JSON.stringify(extra)}: ${result.message}`);
    }

    assert.equal((await account()).password, accountBefore.password);
    assert.equal(await db.session.count({ where: { userId } }), sessionsBefore);
    assert.equal(await audits(), auditsBefore);
    await db.membership.updateMany({ where: { userId }, data: { status: 'ACTIVE' } });
    assert.ok(await sessionOf(cookie));
  } finally {
    await db.membership.updateMany({ where: { userId }, data: { role: 'ADMIN', status: 'ACTIVE' } });
  }
});

test('#183: un propietario tampoco cambia la suya desde Usuarios, sin la contraseña actual', async () => {
  await db.membership.updateMany({ where: { userId }, data: { role: 'OWNER' } });
  try {
    const result = await actingAs(EMAIL, 'Rotada#Clave2026', () =>
      updateUser(userId, { password: 'Propia#Clave2026' }),
    );
    assert.equal(result.status, 403, result.message);
    assert.equal(await signInStatus('Rotada#Clave2026'), 200);
  } finally {
    await db.membership.updateMany({ where: { userId }, data: { role: 'ADMIN' } });
  }
});
