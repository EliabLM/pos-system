import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { restoreMember, softDeleteMember } from './membership-lifecycle';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #336: giving a membership up revokes the person's assistant connections in
 * that organization, with their tokens, and restoring it does not bring them
 * back. Runs against real PostgreSQL (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-336-${Date.now()}`;
const CLIENT_ID = `https://${TAG}.example.com/client.json`;
let organizationId: string;
let otherOrganizationId: string;
let userId: string;
let colleagueId: string;

const connect = async (user: string, organization: string) => {
  const owner = { clientId: CLIENT_ID, userId: user, referenceId: organization };
  await db.oauthConsent.create({ data: { ...owner, scopes: ['pos:read'], createdAt: new Date() } });
  await db.oauthRefreshToken.create({ data: { ...owner, token: `${TAG}-${user}-${organization}` } });
};

/** Connections and refresh tokens a person has in an organization. */
const connectionsOf = async (user: string, organization: string) => [
  await db.oauthConsent.count({ where: { userId: user, referenceId: organization } }),
  await db.oauthRefreshToken.count({ where: { userId: user, referenceId: organization } }),
];

before(async () => {
  organizationId = (await db.organization.create({ data: { name: `${TAG}-A`, email: `${TAG}-a@pos.test` } })).id;
  otherOrganizationId = (await db.organization.create({ data: { name: `${TAG}-B`, email: `${TAG}-b@pos.test` } })).id;
  userId = (await db.user.create({ data: { name: `${TAG} Admin`, email: `${TAG}-admin@pos.test` } })).id;
  colleagueId = (await db.user.create({ data: { name: `${TAG} Otro`, email: `${TAG}-otro@pos.test` } })).id;
  await db.membership.createMany({
    data: [
      { userId, organizationId, role: 'ADMIN' },
      { userId, organizationId: otherOrganizationId, role: 'ADMIN' },
      { userId: colleagueId, organizationId, role: 'ADMIN' },
    ],
  });
  await db.oauthClient.create({ data: { clientId: CLIENT_ID, name: TAG } });
  await connect(userId, organizationId);
  await connect(userId, otherOrganizationId);
  await connect(colleagueId, organizationId);
});

after(async () => {
  const organizations = { in: [organizationId, otherOrganizationId] };
  await db.oauthRefreshToken.deleteMany({ where: { clientId: CLIENT_ID } });
  await db.oauthConsent.deleteMany({ where: { clientId: CLIENT_ID } });
  await db.oauthClient.deleteMany({ where: { clientId: CLIENT_ID } });
  await db.membership.deleteMany({ where: { organizationId: organizations } });
  await db.user.deleteMany({ where: { id: { in: [userId, colleagueId] } } });
  await db.organization.deleteMany({ where: { id: organizations } });
  await app.$disconnect();
  await db.$disconnect();
});

test('la baja revoca las conexiones de asistente de la persona en esa organización', async () => {
  await app.$transaction((tx) => softDeleteMember(tx, { userId, organizationId }));

  assert.deepEqual(await connectionsOf(userId, organizationId), [0, 0]);
  assert.deepEqual(await connectionsOf(userId, otherOrganizationId), [1, 1], 'las de otra organización siguen');
  assert.deepEqual(await connectionsOf(colleagueId, organizationId), [1, 1], 'las de otra persona siguen');
});

test('restaurar la membresía no revive las conexiones', async () => {
  await app.$transaction((tx) => restoreMember(tx, { userId, organizationId }));

  assert.deepEqual(await connectionsOf(userId, organizationId), [0, 0]);
});
