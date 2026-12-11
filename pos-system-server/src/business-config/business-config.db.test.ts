import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const CONFIG = '/api/v1/business-config';
const SETTINGS = '/api/v1/business-config/settings';
const SETTING = '/api/v1/business-config/settings/{key}';
const LOCKED = 'No se puede cambiar el tipo de negocio después del onboarding';

describe('configuración del negocio por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const send = async (method: HttpMethod, path: string, cookie: string, body?: object, key = '') => {
    const pending = request(app)[method](path.replace('{key}', encodeURIComponent(key))).set('cookie', cookie);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const businessTypeOf = async (tenant: Tenant) =>
    (await db.systemConfig.findMany({ where: { organizationId: tenant.organization.id, key: 'business_type' } })).map(
      (row) => row.value,
    );

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    await db.systemConfig.createMany({
      data: [
        { organizationId: alpha.organization.id, key: 'business_type', value: 'shoe_store' },
        { organizationId: alpha.organization.id, key: 'old', value: 'x', isDeleted: true, deletedAt: new Date() },
      ],
    });
  });
  afterAll(async () => {
    await db.systemConfig.deleteMany({ where: { organizationId: { in: [alpha.organization.id, beta.organization.id] } } });
    await fixtures.cleanUp();
  });

  describe('GET /business-config', () => {
    const businessTypeSetting = { key: 'business_type', value: 'shoe_store', type: 'STRING', description: null };

    it('el propietario lee el giro y todas las claves de su negocio, nunca las borradas', async () => {
      await send('post', SETTINGS, owner, { key: 'margen_interno', value: '30' });

      const res = await send('get', CONFIG, owner);

      expect(res.status).toBe(200);
      expect(res.body.businessType).toBe('shoe_store');
      expect(res.body.settings).toEqual([
        businessTypeSetting,
        { key: 'margen_interno', value: '30', type: 'STRING', description: null },
      ]);
    });

    it('el administrador solo lee el giro, no las claves que crea el propietario', async () => {
      await send('post', SETTINGS, owner, { key: 'nota_privada', value: 'solo del dueño' });

      const res = await send('get', CONFIG, admin);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ businessType: 'shoe_store', settings: [businessTypeSetting] });
    });

    it('una organización sin giro lo recibe en null y no ve lo de otra', async () => {
      const res = await send('get', CONFIG, betaOwner);

      expect(res.body).toEqual({ businessType: null, settings: [] });
    });
  });

  describe('el giro no cambia después del alta', () => {
    it('no se edita', async () => {
      const res = await send('patch', SETTING, owner, { value: 'liquor_store' }, 'business_type');

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe(LOCKED);
      expect(await businessTypeOf(alpha)).toEqual(['shoe_store']);
    });

    it.each(['business_type', ' business_type '])('no se crea («%s»), tampoco si el negocio no lo tiene', async (key) => {
      const res = await send('post', SETTINGS, betaOwner, { key, value: 'liquor_store' });

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe(LOCKED);
      expect(await businessTypeOf(beta)).toEqual([]);
    });
  });

  describe('el resto de claves', () => {
    it('el propietario crea una y la edita', async () => {
      const created = await send('post', SETTINGS, owner, { key: 'ticket_footer', value: 'Gracias' });
      expect(created.status).toBe(201);
      expect(created.body).toEqual({ key: 'ticket_footer', value: 'Gracias', type: 'STRING', description: null });

      const edited = await send('patch', SETTING, owner, { value: 'Vuelve pronto' }, 'ticket_footer');
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({ key: 'ticket_footer', value: 'Vuelve pronto' });
      expect((await send('get', CONFIG, owner)).body.settings).toContainEqual(edited.body);
    });

    it('no repite una clave', async () => {
      await send('post', SETTINGS, owner, { key: 'repetida', value: '1' });

      const res = await send('post', SETTINGS, owner, { key: 'repetida', value: '2' });

      expect(res.status).toBe(409);
    });

    it('editar una que no existe, o de otra organización, responde 404', async () => {
      await send('post', SETTINGS, owner, { key: 'solo_alfa', value: '1' });

      expect((await send('patch', SETTING, owner, { value: '2' }, 'no_existe')).status).toBe(404);
      expect((await send('patch', SETTING, betaOwner, { value: '2' }, 'solo_alfa')).status).toBe(404);
    });

    it('el administrador no crea ni edita', async () => {
      await send('post', SETTINGS, owner, { key: 'del_dueno', value: '1' });

      expect((await send('post', SETTINGS, admin, { key: 'del_admin', value: '1' })).status).toBe(403);
      expect((await send('patch', SETTING, admin, { value: '2' }, 'del_dueno')).status).toBe(403);
      expect(await db.systemConfig.findFirstOrThrow({ where: { key: 'del_dueno' } })).toMatchObject({ value: '1' });
    });

    it('un campo desconocido responde 422, al crear y al editar, y no guarda nada', async () => {
      await send('post', SETTINGS, owner, { key: 'sin_tocar', value: '1' });

      const post = await send('post', SETTINGS, owner, { key: 'de_mas', value: '1', noExiste: true });
      // Al editar solo cambia el valor: `type` es un campo que no existe.
      const patch = await send('patch', SETTING, owner, { value: '2', type: 'NUMBER' }, 'sin_tocar');

      for (const res of [post, patch]) {
        expect(res.status).toBe(422);
        expect(res.body.type).toBe('urn:pos-agil:problem:validation');
      }
      const where = { organizationId: alpha.organization.id };
      expect(await db.systemConfig.count({ where: { ...where, key: 'de_mas' } })).toBe(0);
      expect(await db.systemConfig.findFirstOrThrow({ where: { ...where, key: 'sin_tocar' } })).toMatchObject({
        value: '1',
        type: 'STRING',
      });
    });

    it('responde 422 sin clave o sin valor', async () => {
      expect((await send('post', SETTINGS, owner, { value: '1' })).status).toBe(422);
      expect((await send('patch', SETTING, owner, {}, 'del_dueno')).status).toBe(422);
    });
  });
});
