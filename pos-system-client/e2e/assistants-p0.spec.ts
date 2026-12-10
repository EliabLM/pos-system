import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { ADMIN, OWNER, loginUI } from './fixtures/auth';

// #336: «Asistentes conectados» en Mi Perfil. La conexión la crea la API al
// aceptar el permiso (probado en pos-system-server); aquí se siembra.
const db = createPrismaClient();
const CLIENT_ID = 'https://e2e-336.example.com/oauth/client.json';
const NAME = 'Asistente E2E';

const removeConnections = async () => {
  await db.oauthConsent.deleteMany({ where: { clientId: CLIENT_ID } });
  await db.oauthClient.deleteMany({ where: { clientId: CLIENT_ID } });
};

test.beforeAll(async () => {
  await removeConnections();
  await db.oauthClient.create({ data: { clientId: CLIENT_ID, name: NAME } });
  for (const [email, scopes] of [
    [OWNER.email, ['pos:read', 'pos:write']],
    [ADMIN.email, ['pos:read']],
  ] as const) {
    const user = await db.user.findFirstOrThrow({
      where: { email, isDeleted: false },
      include: { memberships: { where: { deletedAt: null } } },
    });
    await db.oauthConsent.create({
      data: {
        clientId: CLIENT_ID,
        userId: user.id,
        referenceId: user.memberships[0]!.organizationId,
        scopes: [...scopes],
        createdAt: new Date('2026-12-10T13:30:00.000Z'),
      },
    });
  }
});

test.afterAll(async () => {
  await removeConnections();
  await db.$disconnect();
});

test('P0 asistentes: el propietario ve su asistente conectado en Mi Perfil y lo desconecta', async ({ page }) => {
  await loginUI(page, OWNER);
  await page.getByRole('button', { name: 'Menú de usuario' }).click();
  await page.getByRole('menuitem', { name: 'Mi Perfil' }).click();

  const section = page.getByRole('region', { name: 'Asistentes conectados' });
  // Only their own: the administrator's connection is not listed.
  const connection = section.getByRole('listitem').filter({ hasText: NAME });
  await expect(connection).toHaveCount(1);
  await expect(connection).toContainText('e2e-336.example.com');
  await expect(connection).toContainText('Pos Demo Org');
  await expect(connection).toContainText('Operar');
  await expect(connection).toContainText('10 de diciembre de 2026');
  await expect(connection).toContainText('Sin uso todavía');

  await connection.getByRole('button', { name: `Desconectar ${NAME}` }).click();
  await connection.getByRole('button', { name: 'Sí, desconectar' }).click();

  await expect(page.getByText('Asistente desconectado')).toBeVisible();
  await expect(connection).toHaveCount(0);
  expect(await db.oauthConsent.count({ where: { clientId: CLIENT_ID } })).toBe(1);
});
