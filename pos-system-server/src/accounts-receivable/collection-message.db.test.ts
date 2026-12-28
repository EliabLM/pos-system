import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const RECEIVABLE = '/api/v1/accounts-receivable';
const MESSAGE = `${RECEIVABLE}/customers/{id}/collection-message`;
const OPENED = `${RECEIVABLE}/customers/{id}/collection-message/opened`;
const MONDAY = new Date('2026-12-28T10:00:00-05:00');

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  shiftId: string;
}

interface Preview {
  customer: { id: string; firstName: string };
  unavailable: 'NO_PHONE' | 'NO_BALANCE' | null;
  phone: string | null;
  phoneLabel: string | null;
  message: string | null;
  url: string | null;
  warnings: { kind: string; title: string; detail: string }[];
}

describe('cobrar por WhatsApp: el mensaje de un cliente (#903)', { timeout: 30_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let example: Tenant;
  let other: Tenant;
  let centro: Counter;
  let norte: Counter;
  let sur: Counter;
  let surAdmin: Member;
  let contract: OpenApiDocument;
  const ids = {} as Record<'marta' | 'jorge' | 'pedro' | 'raro' | 'nadie' | 'ajeno', string>;
  const cookies = new Map<string, string>();
  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const counterIn = async (tenant: Tenant, storeId: string, label: string, cashier?: Member): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const member = cashier ?? (await fixtures.createUser(label));
    if (!cashier) {
      await db.membership.create({ data: { userId: member.id, organizationId, role: 'ADMIN', defaultStoreId: storeId } });
    }
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    const product = await db.product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 10_000, currentStock: 10_000 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return {
      cashier: member,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      shiftId: opened.body.id as string,
    };
  };

  const customerIn = async (tenant: Tenant, firstName: string, lastName: string, phone?: string) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, documentType: 'CC', ...(phone ? { phone } : {}) } })).id;

  const sellOn = async (counter: Counter, { units, dueDate, customerId, day }: { units: number; dueDate: string; customerId: string; day: string }) => {
    const res = await request(app)
      .post('/api/v1/sales')
      .set('cookie', await as(counter.cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId,
        status: 'CREDIT',
        dueDate,
        saleDate: `${day}T10:00:00-05:00`,
        items: [{ productId: counter.productId, quantity: units }],
        payments: [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const previewOf = async (member: Member, customerId: string) => {
    const res = await request(app).get(`${RECEIVABLE}/customers/${customerId}/collection-message`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', MESSAGE);
    return res;
  };

  const open = async (member: Member, customerId: string) => {
    const res = await request(app).post(`${RECEIVABLE}/customers/${customerId}/collection-message/opened`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'post', OPENED);
    return res;
  };

  const opened = (organizationId: string, customerId: string) =>
    db.customerCollectionContact.findMany({ where: { organizationId, customerId }, orderBy: { openedAt: 'asc' } });

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(MONDAY);
    contract = await readContract(app);
    example = await fixtures.createTenant('ejemplo-whatsapp');
    other = await fixtures.createTenant('otro-whatsapp');
    await db.organization.update({ where: { id: example.organization.id }, data: { name: 'Variedades Doña Luisa' } });
    await db.user.update({ where: { id: example.owner.id }, data: { name: 'Luisa' } });
    example.owner.name = 'Luisa';

    const norteStore = await db.store.create({ data: { organizationId: example.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' } });
    const surStore = await db.store.create({ data: { organizationId: example.organization.id, name: 'Sur', address: 'Calle 3', saleNumberPrefix: 'S' } });
    await db.store.update({ where: { id: example.store.id }, data: { name: 'Centro' } });
    centro = await counterIn(example, example.store.id, 'wa-centro', example.admin);
    norte = await counterIn(example, norteStore.id, 'wa-norte');
    sur = await counterIn(example, surStore.id, 'wa-sur');
    surAdmin = sur.cashier;

    ids.marta = await customerIn(example, 'Marta', 'Gómez', '300 482 1937');
    ids.jorge = await customerIn(example, 'Jorge', 'Pineda', '+57 315 207 6648');
    ids.pedro = await customerIn(example, 'Pedro', 'Ruiz');
    ids.raro = await customerIn(example, 'Rosa', 'Díaz', 'llamar a la casa');
    ids.nadie = await customerIn(example, 'Nadie', 'Debe', '3104482190');
    const first = await sellOn(centro, { units: 18, dueDate: '2026-12-12', customerId: ids.marta, day: '2026-11-28' });
    await db.salePayment.create({ data: { saleId: first, paymentMethodId: centro.cashId, shiftId: centro.shiftId, amount: 100_000, paymentDate: new Date('2026-12-05T11:00:00-05:00') } });
    await sellOn(norte, { units: 12, dueDate: '2027-01-02', customerId: ids.marta, day: '2026-12-18' });
    await sellOn(centro, { units: 5, dueDate: '2027-01-20', customerId: ids.marta, day: '2026-12-23' });
    await sellOn(centro, { units: 35, dueDate: '2026-12-31', customerId: ids.jorge, day: '2026-12-21' });
    await sellOn(centro, { units: 4, dueDate: '2026-12-10', customerId: ids.pedro, day: '2026-12-01' });
    await sellOn(centro, { units: 4, dueDate: '2026-12-10', customerId: ids.raro, day: '2026-12-01' });
    const paid = await sellOn(centro, { units: 3, dueDate: '2026-12-15', customerId: ids.nadie, day: '2026-12-02' });
    await db.salePayment.create({ data: { saleId: paid, paymentMethodId: centro.cashId, shiftId: centro.shiftId, amount: 30_000, paymentDate: new Date('2026-12-09T11:00:00-05:00') } });

    ids.ajeno = await customerIn(other, 'Ajena', 'Cliente', '3001112233');
  }, 150_000);

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('el propietario ve el mensaje a Marta con sus cifras, el celular con 57 y el enlace', async () => {
    const res = await previewOf(example.owner, ids.marta);
    expect(res.status, res.text).toBe(200);
    const text =
      'Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $250.000; $80.000 están vencidos desde el 12 de diciembre.';
    expect(res.body).toEqual({
      customer: { id: ids.marta, firstName: 'Marta' },
      unavailable: null,
      phone: '573004821937',
      phoneLabel: '+57 300 482 1937',
      message: text,
      url: `https://wa.me/573004821937?text=${encodeURIComponent(text)}`,
      warnings: [],
    });
  });

  it('el administrador de Centro recibe un mensaje con lo suyo: $130.000 y $80.000 vencidos', async () => {
    const res = await previewOf(example.admin, ids.marta);
    expect(res.status, res.text).toBe(200);
    expect((res.body as Preview).message).toBe(
      'Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $130.000; $80.000 están vencidos desde el 12 de diciembre.',
    );
  });

  it('sin nada vencido dice cuándo vence el próximo pago', async () => {
    const res = await previewOf(example.owner, ids.jorge);
    expect((res.body as Preview).message).toBe(
      'Hola, Jorge. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $350.000; el próximo pago vence el 31 de diciembre.',
    );
    expect((res.body as Preview).phone).toBe('573152076648');
  });

  it('sin un celular válido no hay mensaje ni enlace, aunque deba', async () => {
    for (const id of [ids.pedro, ids.raro]) {
      const res = await previewOf(example.owner, id);
      expect(res.status, res.text).toBe(200);
      expect(res.body).toMatchObject({ unavailable: 'NO_PHONE', phone: null, phoneLabel: null, message: null, url: null });
    }
  });

  it('sin saldo no hay mensaje: un cliente que ya pagó no recibe cobro', async () => {
    const res = await previewOf(example.owner, ids.nadie);
    expect(res.body).toMatchObject({ unavailable: 'NO_BALANCE', message: null, url: null });
  });

  it('un administrador de una tienda donde el cliente no debe no tiene nada que cobrar', async () => {
    const res = await previewOf(surAdmin, ids.marta);
    expect(res.body).toMatchObject({ unavailable: 'NO_BALANCE', message: null });
    expect((await open(surAdmin, ids.marta)).status).toBe(409);
    expect(await opened(example.organization.id, ids.marta)).toHaveLength(0);
  });

  describe('la advertencia del horario, sin bloquear', () => {
    const warningAt = async (iso: string) => {
      at(iso);
      const res = await previewOf(example.owner, ids.marta);
      expect(res.status, res.text).toBe(200);
      expect((res.body as Preview).message).not.toBeNull();
      return (res.body as Preview).warnings;
    };

    it('un sábado a las 4:20 p. m.', async () => {
      expect(await warningAt('2026-12-26T16:20:00-05:00')).toEqual([
        {
          kind: 'OUT_OF_HOURS',
          title: 'Es sábado, 4:20 p. m.',
          detail:
            'La ley de cobranza (Ley 2300 de 2023) permite cobrar de lunes a viernes de 7:00 a. m. a 7:00 p. m. y los sábados de 8:00 a. m. a 3:00 p. m. Puedes abrirlo y enviarlo más tarde.',
        },
      ]);
    });

    it('un domingo', async () => {
      expect((await warningAt('2026-12-27T11:00:00-05:00')).map((warning) => warning.kind)).toEqual(['SUNDAY']);
    });

    it('un festivo, el 1 de enero de 2027', async () => {
      expect(await warningAt('2027-01-01T11:00:00-05:00')).toEqual([
        {
          kind: 'HOLIDAY',
          title: 'Hoy es festivo (1 de enero).',
          detail: 'La ley de cobranza no permite cobrar domingos ni festivos. Puedes abrirlo y enviarlo el próximo día hábil.',
        },
      ]);
    });

    it('un sábado a las 2:59 p. m. y un lunes a las 7:00 a. m. no advierten', async () => {
      expect(await warningAt('2026-12-26T14:59:00-05:00')).toEqual([]);
      expect(await warningAt('2026-12-28T07:00:00-05:00')).toEqual([]);
    });

    afterAll(() => vi.setSystemTime(MONDAY));
  });

  describe('abrir el mensaje y el segundo del día', () => {
    it('abrirlo guarda el día y quién lo abrió, y no el texto', async () => {
      at('2026-12-28T09:40:00-05:00');
      const res = await open(example.owner, ids.marta);
      expect(res.status, res.text).toBe(201);
      const rows = await opened(example.organization.id, ids.marta);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ openedById: example.owner.id });
      expect(rows[0]?.openedOn.toISOString().slice(0, 10)).toBe('2026-12-28');
      expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['customerId', 'id', 'openedAt', 'openedById', 'openedOn', 'organizationId']);
    });

    it('queda en la Bitácora, sobre el cliente y a nombre de quien lo abrió', async () => {
      const entries = await db.auditLog.findMany({
        where: { organizationId: example.organization.id, targetId: ids.marta, actorUserId: example.owner.id },
      });
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ action: 'CREATE', theme: 'SALES', targetType: 'customer', metadata: { event: 'customer_collection.opened' } });
    });

    it('el segundo mensaje del día advierte, también al administrador, con la hora y quién', async () => {
      at('2026-12-28T15:00:00-05:00');
      for (const member of [example.owner, example.admin]) {
        const res = await previewOf(member, ids.marta);
        expect((res.body as Preview).message).not.toBeNull();
        expect((res.body as Preview).warnings).toEqual([
          {
            kind: 'ALREADY_OPENED',
            title: 'Hoy ya se abrió un mensaje para Marta.',
            detail: 'A las 9:40 a. m. (Luisa). La ley permite cobrar una vez al día.',
          },
        ]);
      }
    });

    it('no bloquea: se puede abrir otra vez y la advertencia cuenta la última', async () => {
      at('2026-12-28T15:30:00-05:00');
      expect((await open(example.admin, ids.marta)).status).toBe(201);
      expect(await opened(example.organization.id, ids.marta)).toHaveLength(2);
      const res = await previewOf(example.owner, ids.marta);
      expect((res.body as Preview).warnings[0]?.detail).toBe(`A las 3:30 p. m. (${example.admin.name}). La ley permite cobrar una vez al día.`);
    });

    it('al día siguiente no advierte, y a otro cliente tampoco el mismo día', async () => {
      at('2026-12-29T09:00:00-05:00');
      expect((await previewOf(example.owner, ids.marta)).body).toMatchObject({ warnings: [] });
      at('2026-12-28T16:00:00-05:00');
      expect((await previewOf(example.owner, ids.jorge)).body).toMatchObject({ warnings: [] });
    });

    it('sin celular no se puede registrar nada', async () => {
      expect((await open(example.owner, ids.pedro)).status).toBe(409);
      expect(await opened(example.organization.id, ids.pedro)).toHaveLength(0);
    });
  });

  describe('cerca de la medianoche, dos advertencias y administrador sin tienda', () => {
    it('a las 8:30 p. m. de Colombia, que ya es otro día en UTC, cuenta como el día de Colombia', async () => {
      at('2026-12-28T20:30:00-05:00');
      expect((await open(example.owner, ids.jorge)).status).toBe(201);
      const [row] = await opened(example.organization.id, ids.jorge);
      expect(row?.openedOn.toISOString().slice(0, 10)).toBe('2026-12-28');
      expect(row?.openedAt.toISOString()).toBe('2026-12-29T01:30:00.000Z');
      at('2026-12-28T23:59:00-05:00');
      expect(((await previewOf(example.owner, ids.jorge)).body as Preview).warnings.map((warning) => warning.kind)).toEqual([
        'OUT_OF_HOURS',
        'ALREADY_OPENED',
      ]);
      at('2026-12-29T00:01:00-05:00');
      expect(((await previewOf(example.owner, ids.jorge)).body as Preview).warnings.map((warning) => warning.kind)).toEqual([
        'OUT_OF_HOURS',
      ]);
    });

    it('un sábado en la tarde con un mensaje ya abierto muestra las dos advertencias, el horario primero', async () => {
      at('2026-12-26T16:20:00-05:00');
      expect((await open(example.owner, ids.marta)).status).toBe(201);
      at('2026-12-26T16:40:00-05:00');
      const res = await previewOf(example.owner, ids.marta);
      expect((res.body as Preview).warnings).toEqual([
        expect.objectContaining({ kind: 'OUT_OF_HOURS', title: 'Es sábado, 4:40 p. m.' }),
        {
          kind: 'ALREADY_OPENED',
          title: 'Hoy ya se abrió un mensaje para Marta.',
          detail: 'A las 4:20 p. m. (Luisa). La ley permite cobrar una vez al día.',
        },
      ]);
    });

    it('un administrador sin tienda asignada recibe 403, para leer y para registrar', async () => {
      at('2026-12-28T10:00:00-05:00');
      const lost = await fixtures.createUser('wa-sin-tienda');
      await db.membership.create({ data: { userId: lost.id, organizationId: example.organization.id, role: 'ADMIN' } });
      expect((await previewOf(lost, ids.marta)).status).toBe(403);
      const before = await opened(example.organization.id, ids.marta);
      expect((await open(lost, ids.marta)).status).toBe(403);
      expect(await opened(example.organization.id, ids.marta)).toHaveLength(before.length);
    });
  });

  describe('aislamiento por organización', () => {
    it('un cliente de otro negocio no existe, para leer ni para registrar', async () => {
      at('2026-12-28T10:00:00-05:00');
      expect((await previewOf(example.owner, ids.ajeno)).status).toBe(404);
      expect((await open(example.owner, ids.ajeno)).status).toBe(404);
      expect((await previewOf(other.owner, ids.marta)).status).toBe(404);
      expect((await open(other.owner, ids.marta)).status).toBe(404);
      expect(await opened(other.organization.id, ids.ajeno)).toHaveLength(0);
    });

    it('lo que se abrió en un negocio no advierte en otro, ni con la misma persona', async () => {
      const res = await previewOf(other.owner, ids.ajeno);
      expect(res.body).toMatchObject({ unavailable: 'NO_BALANCE', warnings: [] });
    });

    it('sin sesión es 401 y un id que no es uuid es 422', async () => {
      const res = await request(app).get(`${RECEIVABLE}/customers/${ids.marta}/collection-message`);
      expect(res.status).toBe(401);
      expect((await previewOf(example.owner, 'no-es-un-uuid')).status).toBe(422);
    });
  });
});
