import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { createTenantFixtures, signIn, type Tenant } from './test/fixtures.js';

const API_LIMIT = 300;
const PERSON_LIMIT = 1000;
const LIGHT_PATH = '/api/v1/no-existe';
const SHARED_IP = '203.0.113.50';

describe('límite general por sesión con sesiones reales', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  let tenant: Tenant;
  let other: Tenant;
  let ownerCookie: string;
  let adminCookie: string;

  beforeAll(async () => {
    tenant = await fixtures.createTenant('limite');
    other = await fixtures.createTenant('limite-otro');
    ownerCookie = await signIn(app, tenant.owner.email);
    adminCookie = await signIn(app, tenant.admin.email);
  });
  afterAll(() => fixtures.cleanUp());

  const get = (headers: Record<string, string>) => request(app).get(LIGHT_PATH).set(headers);
  const fromSharedIp = (extra: Record<string, string> = {}) => ({ 'x-forwarded-for': SHARED_IP, ...extra });

  async function send(times: number, headers: Record<string, string>): Promise<number[]> {
    const statuses: number[] = [];
    for (let sent = 0; sent < times; sent += 50) {
      const batch = await Promise.all(
        Array.from({ length: Math.min(50, times - sent) }, () => get(headers).then((res) => res.status)),
      );
      statuses.push(...batch);
    }
    return statuses;
  }

  it('dos sesiones desde la misma IP superan juntas el tope de una sin 429', async () => {
    const owner = await send(PERSON_LIMIT, fromSharedIp({ cookie: ownerCookie }));
    const admin = await send(PERSON_LIMIT, fromSharedIp({ cookie: adminCookie }));

    expect([...owner, ...admin].filter((status) => status === 429)).toEqual([]);
    expect((await get(fromSharedIp({ cookie: ownerCookie }))).status).toBe(429);
    expect((await get(fromSharedIp({ cookie: adminCookie }))).status).toBe(429);
  }, 120_000);

  it('cambiar la IP o las cabeceras no da más tope a una sesión', async () => {
    const res = await get({ 'x-forwarded-for': '198.51.100.7, 192.0.2.77', 'x-real-ip': '192.0.2.78', cookie: ownerCookie });

    expect(res.status).toBe(429);
  });

  it('una cookie inventada cuenta por la IP, no abre un tope propio ni usa el de otra sesión', async () => {
    const forged = ownerCookie.replace(/=[^;]+/, '=inventada.firma');
    const ip = '203.0.113.51';
    const statuses = await send(API_LIMIT + 1, { 'x-forwarded-for': ip, cookie: forged });

    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
    expect((await get({ 'x-forwarded-for': '203.0.113.52', cookie: forged })).status).not.toBe(429);
  });

  it('sin sesión cuenta por IP y no frena a una sesión de la misma IP', async () => {
    const ip = '203.0.113.53';
    const anonymous = await send(API_LIMIT + 1, { 'x-forwarded-for': ip });
    expect(anonymous.filter((status) => status === 429)).toHaveLength(1);

    const third = await signIn(app, other.owner.email);
    expect((await get({ 'x-forwarded-for': ip, cookie: third })).status).toBe(404);
  });
});
