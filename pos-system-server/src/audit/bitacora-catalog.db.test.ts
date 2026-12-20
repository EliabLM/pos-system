import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Actor } from '@pos/core/actor-error';
import { createCategory, deleteBrand, deleteCategory, deletePaymentMethod, deleteSeller } from '@pos/core/catalog-writes';
import { createCustomer, deleteCustomer, toggleCustomerActive, updateCustomer } from '@pos/core/customers';
import { prisma } from '@pos/core/db';
import { deleteProduct } from '@pos/core/product-writes';
import { deleteStore } from '@pos/core/stores';
import { deleteSupplier, toggleSupplierActive } from '@pos/core/suppliers';
import { setMemberActive } from '@pos/core/users';
import { runAsTenant } from '@pos/core/tenant';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

interface Row {
  id: string;
  actorUserId: string | null;
  organizationId: string | null;
  storeId: string | null;
  targetType: string | null;
  targetId: string | null;
  action: string;
  theme: string | null;
  sequence: bigint | null;
  oldValues: unknown;
  newValues: unknown;
  metadata: unknown;
}

const stored = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? String(item) : item));

describe('la Bitácora registra el catálogo, el inventario, las compras y el negocio (#600)', { timeout: 60_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const send = async (method: 'post' | 'patch' | 'delete', path: string, body?: object, member?: Member) => {
    const req = request(app)
      [method](`/api/v1${path}`)
      .set('cookie', await as(member ?? alpha.owner))
      .set('idempotency-key', randomUUID());
    return body ? req.send(body) : req;
  };

  const ok = async (pending: Promise<request.Response>, status = 201) => {
    const res = await pending;
    if (res.status !== status) throw new Error(`${res.status}: ${res.text}`);
    return res.body as Record<string, unknown> & { id: string };
  };

  const rowsOf = (targetId: string, event?: string) =>
    db.auditLog.findMany({
      where: {
        organizationId: alpha.organization.id,
        targetId,
        ...(event ? { metadata: { path: ['event'], equals: event } } : {}),
      },
      orderBy: { sequence: 'asc' },
    }) as Promise<Row[]>;

  const only = async (targetId: string, event: string) => {
    const rows = await rowsOf(targetId, event);
    expect(rows, `un solo registro ${event}`).toHaveLength(1);
    return rows[0] as Row;
  };

  const owner = (): Actor => ({
    userId: alpha.owner.id,
    organizationId: alpha.organization.id,
    role: 'OWNER',
    storeId: null,
    channel: { kind: 'WEB' },
  });

  const asWeb = <Result>(work: (actor: Actor) => Promise<Result>) =>
    runAsTenant(alpha.organization.id, () => work(owner()));

  beforeAll(async () => {
    alpha = await fixtures.createTenant('bitacora-catalogo');
  });
  afterAll(async () => {
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS bitacora_catalogo_falla ON audit_logs');
    await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS bitacora_catalogo_falla()');
    await db.auditLog.deleteMany({ where: { organizationId: alpha.organization.id } });
    await db.systemConfig.deleteMany({ where: { organizationId: alpha.organization.id } });
    await fixtures.cleanUp();
  });

  describe('una categoría', () => {
    it('crearla guarda todos sus datos; editarla solo lo que cambió; guardarla igual no deja registro; borrarla guarda todo', async () => {
      const category = await ok(send('post', '/categories', { name: 'Bebidas', description: 'Frías' }));

      const created = await only(category.id, 'category.created');
      expect(created).toMatchObject({
        actorUserId: alpha.owner.id,
        action: 'CREATE',
        theme: 'CATALOG',
        targetType: 'category',
        oldValues: null,
        newValues: { name: 'Bebidas', description: 'Frías', isActive: true },
        metadata: { event: 'category.created', channel: 'APP' },
      });

      await ok(send('patch', `/categories/${category.id}`, { name: 'Bebidas frías' }), 200);
      await ok(send('patch', `/categories/${category.id}`, { name: 'Bebidas frías', description: 'Frías' }), 200);
      const updated = await only(category.id, 'category.updated');
      expect(updated).toMatchObject({
        action: 'UPDATE',
        oldValues: { name: 'Bebidas' },
        newValues: { name: 'Bebidas frías' },
      });

      await asWeb((actor) => deleteCategory(prisma, actor, category.id));
      const deleted = await only(category.id, 'category.deleted');
      expect(deleted).toMatchObject({
        action: 'SOFT_DELETE',
        oldValues: { name: 'Bebidas frías', description: 'Frías', isActive: true },
        newValues: null,
        metadata: { event: 'category.deleted', channel: 'WEB' },
      });
      expect(Number(deleted.sequence)).toBeGreaterThan(Number(updated.sequence));
    });

    it('la misma escritura desde la API (la app) y desde la web deja el mismo registro, con su canal', async () => {
      const fromApp = await ok(send('post', '/categories', { name: 'Desde la app', description: null }));
      const fromWeb = await asWeb((actor) => createCategory(prisma, actor, { name: 'Desde la web' }));

      const app = await only(fromApp.id, 'category.created');
      const web = await only(fromWeb.id, 'category.created');
      const shape = (row: Row) => ({
        action: row.action,
        theme: row.theme,
        targetType: row.targetType,
        actorUserId: row.actorUserId,
        keys: Object.keys(row.newValues as object).sort(),
      });
      expect(shape(web)).toEqual(shape(app));
      expect([app.metadata, web.metadata]).toEqual([
        { event: 'category.created', channel: 'APP' },
        { event: 'category.created', channel: 'WEB' },
      ]);
      expect(web.newValues).toEqual({ name: 'Desde la web', description: null, isActive: true });
    });

    it('si el registro falla, la categoría no se crea', async () => {
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION bitacora_catalogo_falla() RETURNS trigger AS $$
        BEGIN
          IF NEW.metadata->>'event' = 'category.created' THEN RAISE EXCEPTION 'la Bitácora falla'; END IF;
          RETURN NEW;
        END $$ LANGUAGE plpgsql`);
      await db.$executeRawUnsafe(
        'CREATE TRIGGER bitacora_catalogo_falla BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION bitacora_catalogo_falla()',
      );
      try {
        const res = await send('post', '/categories', { name: 'Sin registro' });
        expect(res.status).toBe(500);
      } finally {
        await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS bitacora_catalogo_falla ON audit_logs');
      }
      expect(
        await db.category.count({ where: { organizationId: alpha.organization.id, name: 'Sin registro' } }),
      ).toBe(0);
    });
  });

  describe('marcas, unidades, medios de pago y vendedores', () => {
    it('cada uno deja su alta, su cambio y su borrado, y un guardado igual no deja nada', async () => {
      const brand = await ok(send('post', '/brands', { name: 'Marca A' }));
      await ok(send('patch', `/brands/${brand.id}`, { isActive: false }), 200);
      await ok(send('patch', `/brands/${brand.id}`, { isActive: false }), 200);
      await asWeb((actor) => deleteBrand(prisma, actor, brand.id));
      expect((await rowsOf(brand.id)).map((row) => [row.metadata, row.oldValues, row.newValues])).toEqual([
        [{ event: 'brand.created', channel: 'APP' }, null, { name: 'Marca A', description: null, logo: null, isActive: true }],
        [{ event: 'brand.updated', channel: 'APP' }, { isActive: true }, { isActive: false }],
        [{ event: 'brand.deleted', channel: 'WEB' }, { name: 'Marca A', description: null, logo: null, isActive: false }, null],
      ]);

      const unit = await ok(send('post', '/unit-measures', { name: 'Caja', abbreviation: 'cj' }));
      await ok(send('patch', `/unit-measures/${unit.id}`, { abbreviation: 'cja' }), 200);
      await ok(send('patch', `/unit-measures/${unit.id}`, { abbreviation: 'cja' }), 200);
      await ok(send('delete', `/unit-measures/${unit.id}`), 200);
      expect((await rowsOf(unit.id)).map((row) => [row.metadata, row.oldValues, row.newValues])).toEqual([
        [{ event: 'unit_measure.created', channel: 'APP' }, null, { name: 'Caja', abbreviation: 'cj', isActive: true }],
        [{ event: 'unit_measure.updated', channel: 'APP' }, { abbreviation: 'cj' }, { abbreviation: 'cja' }],
        [{ event: 'unit_measure.deleted', channel: 'APP' }, { name: 'Caja', abbreviation: 'cja', isActive: true }, null],
      ]);

      const method = await ok(send('post', '/payment-methods', { name: 'Nequi', type: 'TRANSFER' }));
      await ok(send('patch', `/payment-methods/${method.id}`, { name: 'Nequi empresa' }), 200);
      await ok(send('patch', `/payment-methods/${method.id}`, { name: 'Nequi empresa' }), 200);
      await asWeb((actor) => deletePaymentMethod(prisma, actor, method.id));
      expect((await rowsOf(method.id)).map((row) => [row.metadata, row.oldValues, row.newValues])).toEqual([
        [{ event: 'payment_method.created', channel: 'APP' }, null, { name: 'Nequi', type: 'TRANSFER', isActive: true }],
        [{ event: 'payment_method.updated', channel: 'APP' }, { name: 'Nequi' }, { name: 'Nequi empresa' }],
        [
          { event: 'payment_method.deleted', channel: 'WEB' },
          { name: 'Nequi empresa', type: 'TRANSFER', isActive: true },
          null,
        ],
      ]);

      const seller = await ok(send('post', '/sellers', { name: 'Vendedor externo' }));
      await ok(send('patch', `/sellers/${seller.id}`, { name: 'Vendedor de ruta' }), 200);
      await ok(send('patch', `/sellers/${seller.id}`, { name: 'Vendedor de ruta' }), 200);
      await asWeb((actor) => deleteSeller(prisma, actor, seller.id));
      expect((await rowsOf(seller.id)).map((row) => [row.metadata, row.oldValues, row.newValues])).toEqual([
        [{ event: 'seller.created', channel: 'APP' }, null, { name: '***', userId: null, isActive: true }],
        [{ event: 'seller.updated', channel: 'APP' }, { name: '***' }, { name: '***' }],
        [{ event: 'seller.deleted', channel: 'WEB' }, { name: '***', userId: null, isActive: true }, null],
      ]);
    });

    it('el nombre de un vendedor, manual o de una persona, sale como *** y se lee con el nombre de hoy (#601)', async () => {
      const seller = await ok(send('post', '/sellers', { name: 'Marta Ruiz' }));
      await ok(send('patch', `/sellers/${seller.id}`, { isActive: false }), 200);
      const rows = await rowsOf(seller.id);
      expect(rows.map((row) => [row.oldValues, row.newValues])).toEqual([
        [null, { name: '***', userId: null, isActive: true }],
        [{ isActive: true }, { isActive: false }],
      ]);
      expect(stored(rows)).not.toContain('Marta Ruiz');
      const read = await request(app)
        .get('/api/v1/audit-logs')
        .query({ event: 'seller.created', limit: 1 })
        .set('cookie', await as(alpha.owner));
      expect(read.body.data[0]).toMatchObject({ description: 'Marta Ruiz' });
    });
  });

  describe('un producto', () => {
    it('crearlo, cambiar su precio, guardarlo igual y borrarlo dejan su registro con el antes y el después', async () => {
      const product = await ok(
        send('post', '/products', { name: 'Gaseosa 400 ml', costPrice: 1_500, salePrice: 2_500, minStock: 5, currentStock: 12 }),
      );

      const created = await only(product.id, 'product.created');
      expect(created).toMatchObject({ theme: 'CATALOG', targetType: 'product', oldValues: null });
      expect(created.newValues).toEqual({
        name: 'Gaseosa 400 ml',
        description: null,
        image: null,
        barcode: null,
        sku: null,
        categoryId: null,
        brandId: null,
        unitMeasureId: null,
        costPrice: 1500,
        salePrice: 2500,
        minStock: 5,
        currentStock: 12,
        alcoholGrade: null,
        volume: null,
        size: null,
        color: null,
        model: null,
        isActive: true,
      });

      await ok(send('patch', `/products/${product.id}`, { salePrice: 2_800, isActive: false }), 200);
      await ok(send('patch', `/products/${product.id}`, { salePrice: 2_800 }), 200);
      const updated = await only(product.id, 'product.updated');
      expect([updated.oldValues, updated.newValues]).toEqual([
        { salePrice: 2500, isActive: true },
        { salePrice: 2800, isActive: false },
      ]);
      expect(await rowsOf(product.id, 'product.price_changed')).toEqual([]);

      await asWeb((actor) => deleteProduct(prisma, actor, product.id));
      const deleted = await only(product.id, 'product.deleted');
      expect(deleted.oldValues).toMatchObject({ name: 'Gaseosa 400 ml', salePrice: 2800, currentStock: 12, isActive: false });
      expect(deleted.newValues).toBeNull();
    });
  });

  describe('el inventario', () => {
    it('la Entrada, la Salida y el Ajuste dejan stock_movement.created; borrar el último deja el stock de antes y el de después', async () => {
      const product = (
        await db.product.create({
          data: { organizationId: alpha.organization.id, name: 'Harina', costPrice: 2_000, salePrice: 3_000, currentStock: 10 },
          select: { id: true },
        })
      ).id;
      const movement = async (path: string, quantity: number, reason: string) => {
        const body = await ok(send('post', `/stock-movements/${path}`, { items: [{ productId: product, quantity }], reason }));
        return ((body as unknown as { movements: { id: string }[] }).movements[0] as { id: string }).id;
      };

      const entry = await movement('entries', 5, 'Llegó sin compra');
      const exit = await movement('exits', 3, 'Producto dañado');
      const adjustment = await movement('adjustments', 11, 'Conteo');

      const values = async (id: string) => {
        const row = await only(id, 'stock_movement.created');
        expect(row).toMatchObject({ theme: 'INVENTORY', targetType: 'stock_movement', action: 'CREATE', oldValues: null });
        return row.newValues;
      };
      expect(await values(entry)).toEqual({
        productId: product,
        storeId: null,
        type: 'IN',
        quantity: 5,
        previousStock: 10,
        newStock: 15,
        reason: 'Llegó sin compra',
        reference: null,
      });
      expect(await values(exit)).toMatchObject({ type: 'OUT', quantity: 3, previousStock: 15, newStock: 12 });
      expect(await values(adjustment)).toMatchObject({ type: 'ADJUSTMENT', quantity: 11, previousStock: 12, newStock: 11 });
      expect(await rowsOf(product, 'stock.adjusted')).toEqual([]);

      await ok(send('delete', `/stock-movements/${adjustment}`), 200);
      const deleted = await only(adjustment, 'stock_movement.deleted');
      expect([deleted.oldValues, deleted.newValues]).toEqual([
        {
          productId: product,
          storeId: null,
          type: 'ADJUSTMENT',
          quantity: 11,
          previousStock: 12,
          newStock: 11,
          reason: 'Conteo',
          reference: null,
          currentStock: 11,
        },
        { currentStock: 12 },
      ]);
    });
  });

  describe('una compra', () => {
    it('crearla guarda sus datos y sus líneas; recibirla conserva el cambio de costo; repetirla no deja otro registro', async () => {
      const supplier = await ok(send('post', '/suppliers', { name: 'Distribuidora Uno' }));
      const product = (
        await db.product.create({
          data: { organizationId: alpha.organization.id, name: 'Aceite', costPrice: 1_000, salePrice: 2_000, currentStock: 10 },
          select: { id: true },
        })
      ).id;

      const purchase = await ok(
        send('post', '/purchases', { supplierId: supplier.id, notes: 'Pedido semanal', items: [{ productId: product, quantity: 10, unitCost: 1_400 }] }),
      );
      const created = await only(purchase.id, 'purchase.created');
      expect(created).toMatchObject({ theme: 'PURCHASES', action: 'CREATE', oldValues: null });
      expect(created.newValues).toMatchObject({
        supplierId: supplier.id,
        purchaseNumber: purchase.purchaseNumber,
        status: 'PENDING',
        total: 14000,
        notes: 'Pedido semanal',
        receivedDate: null,
        items: [{ productId: product, quantity: 10, unitPrice: 1400, subtotal: 14000 }],
      });

      const key = randomUUID();
      const receive = async () =>
        request(app).post(`/api/v1/purchases/${purchase.id}/receive`).set('cookie', await as(alpha.owner)).set('idempotency-key', key);
      expect((await receive()).status).toBe(200);
      expect((await receive()).status).toBe(200);
      const received = await only(purchase.id, 'purchase.received');
      expect([received.oldValues, received.newValues]).toEqual([
        { status: 'PENDING' },
        {
          status: 'RECEIVED',
          purchaseNumber: purchase.purchaseNumber,
          total: 14000,
          costChanges: [{ productId: product, previousCost: 1000, newCost: 1200 }],
        },
      ]);
    });
  });

  describe('proveedores y clientes', () => {
    it('guardan sus cambios sin los datos de la persona: el correo, el teléfono y el contacto salen como ***', async () => {
      const supplier = await ok(
        send('post', '/suppliers', { name: 'Lácteos del Valle', contactName: 'Marta Gómez', email: 'marta@lacteos.test', city: 'Cali' }),
      );
      await ok(send('patch', `/suppliers/${supplier.id}`, { email: 'compras@lacteos.test', city: 'Palmira' }), 200);
      await ok(send('patch', `/suppliers/${supplier.id}`, { email: 'compras@lacteos.test', city: 'Palmira' }), 200);
      await asWeb((actor) => toggleSupplierActive(prisma, actor, supplier.id));
      await asWeb((actor) => deleteSupplier(prisma, actor, supplier.id));

      const rows = await rowsOf(supplier.id);
      expect(rows.map((row) => [(row.metadata as { event: string }).event, row.oldValues, row.newValues])).toEqual([
        [
          'supplier.created',
          null,
          {
            name: 'Lácteos del Valle',
            contactName: '***',
            email: '***',
            phone: null,
            address: null,
            city: 'Cali',
            department: null,
            taxId: null,
            isActive: true,
          },
        ],
        ['supplier.updated', { email: '***', city: 'Cali' }, { email: '***', city: 'Palmira' }],
        ['supplier.updated', { isActive: true }, { isActive: false }],
        [
          'supplier.deleted',
          {
            name: 'Lácteos del Valle',
            contactName: '***',
            email: '***',
            phone: null,
            address: null,
            city: 'Palmira',
            department: null,
            taxId: null,
            isActive: false,
          },
          null,
        ],
      ]);
      expect(stored(rows.map((row) => [row.oldValues, row.newValues]))).not.toMatch(/marta|lacteos\.test|Gómez/i);

      const customer = await asWeb((actor) =>
        createCustomer(prisma, actor, { firstName: 'Ana', lastName: 'Pérez', email: 'ana@correo.test', city: 'Bogotá' }),
      );
      await asWeb((actor) => updateCustomer(prisma, actor, customer.id, { phone: '3001234567', city: 'Bogotá' }));
      await asWeb((actor) => updateCustomer(prisma, actor, customer.id, { phone: '3001234567' }));
      await asWeb((actor) => toggleCustomerActive(prisma, actor, customer.id));
      await asWeb((actor) => deleteCustomer(prisma, actor, customer.id));
      const customerRows = await rowsOf(customer.id);
      expect(customerRows.map((row) => [(row.metadata as { event: string }).event, row.oldValues, row.newValues])).toEqual([
        [
          'customer.created',
          null,
          {
            firstName: '***',
            lastName: '***',
            email: '***',
            phone: null,
            address: null,
            city: 'Bogotá',
            department: null,
            document: null,
            documentType: null,
            isActive: true,
          },
        ],
        ['customer.updated', { phone: null }, { phone: '***' }],
        ['customer.updated', { isActive: true }, { isActive: false }],
        [
          'customer.deleted',
          {
            firstName: '***',
            lastName: '***',
            email: '***',
            phone: '***',
            address: null,
            city: 'Bogotá',
            department: null,
            document: null,
            documentType: null,
            isActive: false,
          },
          null,
        ],
      ]);
      expect(customerRows.every((row) => row.theme === 'CATALOG')).toBe(true);
      expect(stored(customerRows.map((row) => [row.oldValues, row.newValues]))).not.toMatch(/Ana|Pérez|correo\.test|3001234567/);
    });
  });

  describe('el negocio', () => {
    it('una tienda deja su alta con la Caja principal, su cambio y su borrado; una caja y un dato del negocio también', async () => {
      const store = await ok(send('post', '/stores', { name: 'Sede Norte', address: 'Calle 1 # 2-3' }));
      const [register] = await db.cashRegister.findMany({ where: { storeId: store.id }, select: { id: true } });
      expect(await only(store.id, 'store.created')).toMatchObject({
        theme: 'BUSINESS',
        storeId: store.id,
        newValues: {
          name: 'Sede Norte',
          address: 'Calle 1 # 2-3',
          description: null,
          city: null,
          department: null,
          phone: null,
          saleNumberPrefix: expect.any(String),
          isActive: true,
        },
      });
      expect(await only(register!.id, 'cash_register.created')).toMatchObject({
        theme: 'BUSINESS',
        newValues: { storeId: store.id, name: 'Caja principal', isActive: true },
      });

      await ok(send('patch', `/stores/${store.id}`, { city: 'Medellín' }), 200);
      await ok(send('patch', `/stores/${store.id}`, { city: 'Medellín' }), 200);
      expect(await only(store.id, 'store.updated')).toMatchObject({ oldValues: { city: null }, newValues: { city: 'Medellín' } });

      await ok(send('patch', `/cash-registers/${register!.id}`, { name: 'Caja 1' }), 200);
      await ok(send('patch', `/cash-registers/${register!.id}`, { name: 'Caja 1' }), 200);
      expect(await only(register!.id, 'cash_register.updated')).toMatchObject({
        oldValues: { name: 'Caja principal' },
        newValues: { name: 'Caja 1' },
      });

      await asWeb((actor) => deleteStore(prisma, actor, store.id));
      expect(await only(store.id, 'store.deleted')).toMatchObject({
        oldValues: { name: 'Sede Norte', city: 'Medellín', isActive: true },
        newValues: null,
      });

      await ok(send('post', '/business-config/settings', { key: 'receipt_footer', value: 'Gracias por su compra' }));
      await ok(send('patch', '/business-config/settings/receipt_footer', { value: 'Vuelva pronto' }), 200);
      await ok(send('patch', '/business-config/settings/receipt_footer', { value: 'Vuelva pronto' }), 200);
      const setting = await db.systemConfig.findFirstOrThrow({
        where: { organizationId: alpha.organization.id, key: 'receipt_footer' },
        select: { id: true },
      });
      expect((await rowsOf(setting.id)).map((row) => [row.metadata, row.theme, row.oldValues, row.newValues])).toEqual([
        [
          { event: 'business_setting.created', channel: 'APP' },
          'BUSINESS',
          null,
          { key: 'receipt_footer', value: 'Gracias por su compra', type: 'STRING', description: null },
        ],
        [
          { event: 'business_setting.updated', channel: 'APP' },
          'BUSINESS',
          { value: 'Gracias por su compra' },
          { value: 'Vuelva pronto' },
        ],
      ]);
    });
  });

  describe('gastos y usuarios', () => {
    it('un gasto guarda los ids de su categoría, su medio de pago y su tienda, no sus nombres', async () => {
      const category = await ok(send('post', '/expense-categories', { name: 'Aseo' }));
      const cash = await db.paymentMethod.create({
        data: { organizationId: alpha.organization.id, name: 'Efectivo gastos', type: 'CASH' },
      });
      const expense = await ok(
        send('post', '/expenses', {
          expenseDate: '2026-12-01',
          categoryId: category.id,
          amount: 45_000,
          paymentMethodId: cash.id,
          storeId: alpha.store.id,
        }),
      );
      expect((await only(expense.id, 'expense.created')).newValues).toEqual({
        expenseDate: '2026-12-01',
        amount: 45000,
        categoryId: category.id,
        paymentMethodId: cash.id,
        storeId: alpha.store.id,
        notes: null,
      });
      await ok(send('patch', `/expenses/${expense.id}`, { storeId: null }), 200);
      const updated = await only(expense.id, 'expense.updated');
      expect([updated.oldValues, updated.newValues]).toEqual([{ storeId: alpha.store.id }, { storeId: null }]);
      await ok(send('delete', `/expenses/${expense.id}`), 200);
      expect((await only(expense.id, 'expense.deleted')).oldValues).toEqual({
        expenseDate: '2026-12-01',
        amount: 45000,
        categoryId: category.id,
        paymentMethodId: cash.id,
        storeId: null,
        notes: null,
      });
      expect((await only(category.id, 'expense_category.created')).newValues).toEqual({ name: 'Aseo', isActive: true });
    });

    it('cambiar el rol, el nombre o la tienda de una persona deja user.updated con solo lo que cambió, sin su nombre', async () => {
      const member = alpha.admin;
      await ok(send('patch', `/users/${member.id}`, { name: 'Cajera Nueva' }), 200);
      await ok(send('patch', `/users/${member.id}`, { name: 'Cajera Nueva' }), 200);
      await ok(send('patch', `/users/${member.id}`, { role: 'OWNER', storeId: null }), 200);
      const rows = await rowsOf(member.id, 'user.updated');
      expect(rows.map((row) => [row.theme, row.oldValues, row.newValues])).toEqual([
        ['USERS', { name: '***' }, { name: '***' }],
        ['USERS', { role: 'ADMIN', storeId: alpha.store.id }, { role: 'OWNER', storeId: null }],
      ]);
      expect(await rowsOf(member.id, 'user.role_changed')).toEqual([]);
    });

    it('guardar sin cambios un gasto, una categoría de gasto o el estado de una persona no deja registro (#601)', async () => {
      const category = await ok(send('post', '/expense-categories', { name: 'Papelería' }));
      await ok(send('patch', `/expense-categories/${category.id}`, { name: 'Papelería' }), 200);
      await ok(send('patch', `/expense-categories/${category.id}`, { isActive: true }), 200);
      expect(await rowsOf(category.id, 'expense_category.updated')).toEqual([]);

      const cash = await db.paymentMethod.create({
        data: { organizationId: alpha.organization.id, name: 'Efectivo sin cambios', type: 'CASH' },
      });
      const expense = await ok(
        send('post', '/expenses', {
          expenseDate: '2026-12-02',
          categoryId: category.id,
          amount: 12_000,
          paymentMethodId: cash.id,
          notes: 'Resmas',
        }),
      );
      await ok(
        send('patch', `/expenses/${expense.id}`, {
          expenseDate: '2026-12-02',
          amount: 12_000,
          categoryId: category.id,
          paymentMethodId: cash.id,
          notes: 'Resmas',
        }),
        200,
      );
      expect(await rowsOf(expense.id, 'expense.updated')).toEqual([]);

      const member = await fixtures.createUser('bitacora-catalogo-estado');
      await db.membership.create({
        data: { userId: member.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
      });
      await asWeb((actor) => setMemberActive(prisma, actor, member.id, true));
      expect(await rowsOf(member.id, 'user.updated')).toEqual([]);
      await asWeb((actor) => setMemberActive(prisma, actor, member.id, false));
      await asWeb((actor) => setMemberActive(prisma, actor, member.id, false));
      const rows = await rowsOf(member.id, 'user.updated');
      expect(rows.map((row) => [row.oldValues, row.newValues])).toEqual([[{ isActive: true }, { isActive: false }]]);
    });
  });
});
