import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import { connectAssistant, fakeMetadataTransport, listenFirst } from '../test/assistant.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

interface Answer {
  text: string;
  data: Record<string, unknown>;
  isError: boolean;
}

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  shiftId: string;
}

describe('asistente por MCP: saldos perdidos (#916)', { timeout: 90_000 }, () => {
  const metadata = fakeMetadataTransport();
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let server: ReturnType<typeof createApp>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let alpha: Tenant;
  let beta: Tenant;
  const clients: Client[] = [];
  const connections = new Map<string, Client>();
  const today = businessDayKey(new Date());
  const day = (offset: number) => addDaysToBusinessDay(today, offset);
  const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const ids = {} as Record<'marta' | 'pedro' | 'lucia' | 'ofBeta', string>;
  const sales = {} as Record<'lost' | 'overdueNorte' | 'overdueCentro' | 'betaLost', string>;
  let centro: Counter;
  let norte: Counter;
  let betaCounter: Counter;

  const as = async (member: Member, operate = false) => {
    const key = `${member.email}:${operate}`;
    const cached = connections.get(key);
    if (cached) return cached;
    const { client } = await connectAssistant(api.url, { email: member.email, operate });
    if (!client) throw new Error('sin cliente');
    clients.push(client);
    connections.set(key, client);
    return client;
  };

  const call = async (client: Client, name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
    const result = await client.callTool({ name, arguments: args });
    return {
      text: result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n'),
      data: (result.structuredContent ?? {}) as Record<string, unknown>,
      isError: result.isError === true,
    };
  };

  const db = () => fixtures.db;

  const customerIn = async (tenant: Tenant, firstName: string, lastName: string, data: Record<string, unknown> = {}) =>
    (await db().customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, ...data } })).id;

  const counterIn = async (tenant: Tenant, storeId: string, cashier: Member, label: string): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const cookie = await signIn(server, cashier.email);
    const caja = await db().cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await request(server)
      .post('/api/v1/shifts')
      .set('cookie', cookie)
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (opened.status !== 201) throw new Error(`turno ${opened.status}: ${opened.text}`);
    const product = await db().product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 2_500, currentStock: 10_000 },
    });
    const seller = await db().seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db().paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return {
      cashier,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      shiftId: opened.body.id as string,
    };
  };

  const sell = async (
    counter: Counter,
    { units, due, customerId, paid = 0 }: { units: number; due: number; customerId: string | null; paid?: number },
  ) => {
    const placeholder = customerId
      ? null
      : (await db().customer.create({ data: { organizationId: counter.organizationId, firstName: 'Antes', lastName: randomUUID() } })).id;
    const res = await request(server)
      .post('/api/v1/sales')
      .set('cookie', await signIn(server, counter.cashier.email))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId: customerId ?? placeholder,
        status: 'CREDIT',
        dueDate: day(due),
        items: [{ productId: counter.productId, quantity: units }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      });
    if (res.status !== 201) throw new Error(`venta ${res.status}: ${res.text}`);
    if (placeholder) await db().sale.update({ where: { id: res.body.id as string }, data: { customerId: null } });
    return res.body as { id: string; saleNumber: string };
  };

  const opening = async (counter: Counter, customerId: string, amount: number, due: number, paid = 0) => {
    const balance = await db().customerOpeningBalance.create({
      data: {
        organizationId: counter.organizationId,
        customerId,
        storeId: counter.storeId,
        amount,
        dueDate: asDate(day(due)),
        createdById: counter.cashier.id,
      },
    });
    if (paid > 0) {
      await db().salePayment.create({
        data: { customerOpeningBalanceId: balance.id, paymentMethodId: counter.cashId, shiftId: counter.shiftId, amount: paid },
      });
    }
    return balance;
  };

  const fromApi = async <Body>(member: Member, path: string): Promise<Body> => {
    const res = await request(server).get(path).set('cookie', await signIn(server, member.email));
    if (res.status !== 200) throw new Error(`${path} ${res.status}: ${res.text}`);
    return res.body as Body;
  };

  const REASON = 'Se fue de la ciudad y no contesta.';
  const WARNING = 'Debe $20.000 vencidos y tiene $4.500 perdidos.';

  const writeOff = async (path: string, member: Member) => {
    const res = await request(server)
      .post(path)
      .set('cookie', await signIn(server, member.email))
      .set('idempotency-key', randomUUID())
      .send({ reason: REASON });
    if (res.status !== 201) throw new Error(`write-off ${res.status}: ${res.text}`);
  };

  const payLost = async (counter: Counter, saleId: string, amount: number) => {
    const res = await request(server)
      .post(`/api/v1/sales/${saleId}/payments`)
      .set('cookie', await signIn(server, counter.cashier.email))
      .set('idempotency-key', randomUUID())
      .send({ paymentMethodId: counter.cashId, amount });
    if (res.status !== 201) throw new Error(`abono ${res.status}: ${res.text}`);
  };

  const prepareSale = (member: Member, customer: string, extra: Record<string, unknown> = {}) =>
    as(member, true).then((client) =>
      call(client, 'preparar_venta', {
        items: [{ product: 'Arroz centro', quantity: 1 }],
        customer,
        credit: true,
        dueDate: day(30),
        ...extra,
      }),
    );

  beforeAll(async () => {
    api = await listenFirst();
    server = createApp({ apiUrl: api.url, fetchClientMetadata: metadata.fetchClientMetadata });
    api.serve(server);
    fixtures = createTenantFixtures(server);
    alpha = await fixtures.createTenant('mcp-perdidos-alfa');
    beta = await fixtures.createTenant('mcp-perdidos-beta');

    await db().store.update({ where: { id: alpha.store.id }, data: { name: 'Centro' } });
    const norteStore = await db().store.create({
      data: { organizationId: alpha.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    const norteCashier = await fixtures.createUser('mcp-perdidos-norte');
    await db().membership.create({
      data: { userId: norteCashier.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: norteStore.id },
    });
    centro = await counterIn(alpha, alpha.store.id, alpha.admin, 'centro');
    await counterIn(alpha, alpha.store.id, alpha.owner, 'dueno');
    norte = await counterIn(alpha, norteStore.id, norteCashier, 'norte');
    betaCounter = await counterIn(beta, beta.store.id, beta.admin, 'beta');

    ids.marta = await customerIn(alpha, 'Marta', 'Gómez');
    ids.pedro = await customerIn(alpha, 'Pedro', 'Ruiz');
    ids.lucia = await customerIn(alpha, 'Lucía', 'Sin Deuda');
    ids.ofBeta = await customerIn(beta, 'Cliente', 'de Beta');

    sales.lost = (await sell(centro, { units: 4, due: -10, customerId: ids.marta, paid: 4_000 })).id;
    sales.overdueNorte = (await sell(norte, { units: 8, due: -3, customerId: ids.marta, paid: 5_000 })).id;
    sales.overdueCentro = (await sell(centro, { units: 2, due: -1, customerId: ids.marta })).id;
    const pedroOpening = await opening(centro, ids.pedro, 30_000, -5);
    sales.betaLost = (await sell(betaCounter, { units: 311, due: -2, customerId: ids.ofBeta })).id;
    await writeOff(`/api/v1/sales/${sales.lost}/write-off`, alpha.owner);
    await payLost(centro, sales.lost, 1_500);
    await writeOff(`/api/v1/accounts-receivable/opening-balances/${pedroOpening.id}/write-off`, alpha.owner);
    await writeOff(`/api/v1/sales/${sales.betaLost}/write-off`, beta.owner);
  }, 120_000);

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await fixtures.cleanUp();
    await api.close();
  });

  describe('cuentas_por_cobrar trae aparte lo perdido y lo recuperado', () => {
    it('el propietario ve lo perdido, lo recuperado y lo que sigue perdido fuera del total por cobrar', async () => {
      const answer = await call(await as(alpha.owner), 'cuentas_por_cobrar');

      expect(answer.isError).toBe(false);
      expect(answer.data).toMatchObject({
        total: 20_000,
        overdue: 20_000,
        writtenOff: { count: 2, salesCount: 1, openingBalancesCount: 1, lost: 36_000, recovered: 1_500, stillLost: 34_500 },
      });
      expect(answer.text).toContain('Saldos perdidos: $34.500 siguen perdidos');
      expect(answer.text).toContain('$36.000 dados por perdidos y $1.500 recuperados');
    });

    it('son las cifras de las tarjetas del filtro Perdidos, de cada rol', async () => {
      for (const member of [alpha.owner, alpha.admin, beta.owner]) {
        const answer = await call(await as(member), 'cuentas_por_cobrar');
        const screen = await fromApi<{ summary: Record<string, number> }>(member, '/api/v1/accounts-receivable/written-off');
        expect(answer.data.writtenOff).toEqual(screen.summary);
      }
    });

    it('el administrador recibe solo lo perdido de su tienda', async () => {
      const answer = await call(await as(alpha.admin), 'cuentas_por_cobrar');

      expect(answer.data).toMatchObject({
        store: { name: 'Centro' },
        writtenOff: { count: 2, lost: 36_000, recovered: 1_500, stillLost: 34_500 },
      });
      const norteAnswer = await call(await as(norte.cashier), 'cuentas_por_cobrar');
      expect(norteAnswer.data.writtenOff).toBeNull();
      expect(norteAnswer.text).not.toContain('Saldos perdidos:');
    });

    it('no mezcla lo perdido de otra organización', async () => {
      const mine = await call(await as(alpha.owner), 'cuentas_por_cobrar');
      expect(JSON.stringify(mine.data.writtenOff)).not.toContain('777');
      const theirs = await call(await as(beta.owner), 'cuentas_por_cobrar');
      expect(theirs.data.writtenOff).toMatchObject({ count: 1, lost: 777_500, recovered: 0, stillLost: 777_500 });
    });

    it('sin nada perdido no dice nada de perdidos', async () => {
      const empty = await fixtures.createTenant('mcp-perdidos-vacia');
      const answer = await call(await as(empty.owner), 'cuentas_por_cobrar');
      expect(answer.data.writtenOff).toBeNull();
      expect(answer.text).not.toContain('Saldos perdidos:');
    });

    it('si piden marcar o deshacer, dice que solo consulta y que se hace en Cuentas por cobrar de POS', async () => {
      const owner = await as(alpha.owner, true);
      const { tools } = await owner.listTools();
      const description = tools.find((tool) => tool.name === 'cuentas_por_cobrar')?.description ?? '';
      expect(description).toMatch(/tampoco marca ni deshace saldos perdidos/i);
      expect(tools.map((tool) => tool.name).filter((name) => /perdid|write_off|dar_por/.test(name))).toEqual([]);
      const answer = await call(owner, 'cuentas_por_cobrar');
      expect(answer.text).toContain('tampoco marco ni deshago saldos perdidos');
    });
  });

  describe('preparar_venta avisa al fiar', () => {
    it('a crédito con un cliente que debe y quedó mal, lleva los montos y la frase de la web y deja confirmar', async () => {
      const answer = await prepareSale(alpha.owner, 'Marta');

      expect(answer.isError).toBe(false);
      expect(answer.data.summary).toMatchObject({ creditWarning: { overdue: 20_000, lost: 4_500, store: null } });
      expect(answer.text).toContain(`Aviso: ${WARNING} Puedes seguir con la venta.`);
      const done = await call(await as(alpha.owner, true), 'confirmar', { key: answer.data.key });
      expect(done.isError).toBe(false);
      expect(done.data).toMatchObject({ kind: 'sale', credit: true });
    });

    it('son los mismos montos que el aviso de la web', async () => {
      const res = await request(server)
        .get(`/api/v1/customers/${ids.marta}/credit-warning`)
        .set('cookie', await signIn(server, alpha.owner.email));
      const answer = await prepareSale(alpha.owner, ids.marta);
      expect(answer.data.summary).toMatchObject({ creditWarning: res.body });
    });

    it('el administrador ve solo lo de su tienda, con su nombre', async () => {
      const centroAnswer = await prepareSale(alpha.admin, 'Marta');
      expect(centroAnswer.data.summary).toMatchObject({ creditWarning: { overdue: 5_000, lost: 4_500, store: { name: 'Centro' } } });
      expect(centroAnswer.text).toContain('Aviso: Debe $5.000 vencidos y tiene $4.500 perdidos en Centro. Puedes seguir con la venta.');
      const norteAnswer = await prepareSale(norte.cashier, 'Marta');
      expect(norteAnswer.data.summary).toMatchObject({ creditWarning: { overdue: 15_000, lost: 0, store: { name: 'Norte' } } });
      expect(norteAnswer.text).toContain('Aviso: Debe $15.000 vencidos en Norte.');
    });

    it('un cliente al día, una venta pagada o sin cliente no llevan aviso', async () => {
      const clean = await prepareSale(alpha.owner, 'Lucía');
      expect(clean.data.summary).toMatchObject({ creditWarning: null });
      expect(clean.text).not.toContain('Aviso');
      const paid = await (await as(alpha.owner, true)).callTool({
        name: 'preparar_venta',
        arguments: { items: [{ product: 'Arroz centro', quantity: 1 }], customer: 'Marta' },
      });
      expect(JSON.stringify(paid.structuredContent)).toContain('"creditWarning":null');
    });

    it('si la venta va a aprobación, dice que puede enviarla igual', async () => {
      const answer = await prepareSale(alpha.admin, 'Marta', { items: [{ product: 'Arroz centro', quantity: 20_000 }] });
      expect(answer.data.summary).toMatchObject({ outcome: 'APPROVAL' });
      expect(answer.text).toContain('Puedes enviarla a aprobación igual.');
    });

    it('la vista previa no cambia nada: ni el aviso registra ni lo perdido se mueve', async () => {
      const before = await db().receivableWriteOff.count({ where: { organizationId: alpha.organization.id } });
      await prepareSale(alpha.owner, 'Marta');
      expect(await db().receivableWriteOff.count({ where: { organizationId: alpha.organization.id } })).toBe(before);
    });
  });

});
