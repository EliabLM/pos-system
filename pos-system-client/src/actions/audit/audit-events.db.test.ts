import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { auth } from '@/lib/auth/better-auth';
import { getAuditLogs } from './audit.actions';
import { cancelInvitation, createInvitation } from '../invitation/invitation.actions';
import { updateProduct } from '../product/products.actions';
import { requestSaleApproval, withdrawPendingSale } from '../pending-sale/pending-sale.actions';
import { cancelPurchase, createPurchase, receivePurchase } from '../purchase/purchase.actions';
import { cancelSale, createSale } from '../sale/sale.actions';
import { createStockMovement } from '../stock-movement/stock-movement.actions';
import { softDeleteUser, updateUser } from '../user/user.actions';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-27-${Date.now()}`;
const PASSWORD = 'Auditoria#2026';

let organizationId: string;
let storeId: string;
let owner: { id: string; email: string };
let ownerCookie: string;
let ip = 0;
const userIds: string[] = [];

async function call(path: string, body: unknown, cookie?: string) {
  const headers = new Headers({
    origin: BASE_URL,
    'content-type': 'application/json',
    'user-agent': TAG,
    'x-forwarded-for': `10.27.0.${++ip}`,
  });
  if (cookie) headers.set('cookie', cookie);
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body) }),
  );
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

const signIn = (email: string) => call('/sign-in/email', { email, password: PASSWORD });

async function createMember(label: string, role: 'OWNER' | 'ADMIN') {
  const email = `${TAG}-${label}@pos.test`;
  const user = await db.user.create({
    data: { email, name: `${TAG} ${label}`, emailVerified: true },
  });
  await db.account.create({
    data: { userId: user.id, providerId: 'credential', accountId: user.id, password: await bcrypt.hash(PASSWORD, 4) },
  });
  userIds.push(user.id);
  await db.membership.create({
    data: { userId: user.id, organizationId, role, defaultStoreId: role === 'ADMIN' ? storeId : null },
  });
  return { id: user.id, email };
}

async function auditRows(event: string, where: { actorUserId?: string; targetId?: string } = {}) {
  return db.auditLog.findMany({
    where: { organizationId, metadata: { path: ['event'], equals: event }, ...where },
    orderBy: { sequence: 'asc' },
  });
}

async function auditRow(event: string, where: { actorUserId?: string; targetId?: string } = {}) {
  const rows = await auditRows(event, where);
  assert.equal(rows.length, 1, `se esperaba una fila de ${event}, hay ${rows.length}`);
  return rows[0];
}

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  const store = await db.store.create({ data: { organizationId, name: TAG, address: 'Prueba CI' } });
  storeId = store.id;
  owner = await createMember('owner', 'OWNER');
  ownerCookie = await signIn(owner.email);
  request.headers = new Headers({ cookie: ownerCookie });
  await openShift();
});

async function createProductRow(label: string) {
  return db.product.create({
    data: { organizationId, name: `${TAG}-${label}`, costPrice: 600, salePrice: 1000, currentStock: 20 },
  });
}

let sellerId: string;

async function openShift() {
  const seller = await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor` } });
  sellerId = seller.id;
  const register = await db.cashRegister.create({ data: { organizationId, storeId, name: `${TAG}-caja` } });
  await db.cashShift.create({
    data: { organizationId, cashRegisterId: register.id, openedById: owner.id, base: 0 },
  });
}

async function sell(productId: string, unitPrice?: number) {
  const result = await createSale({
    saleData: { storeId, sellerId, status: 'PENDING', dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    saleItems: [{ productId, quantity: 2, unitPrice }],
  });
  assert.equal(result.status, 201, result.message);
  return result.data!;
}

after(async () => {
  const inOrg = { organizationId };
  await db.auditLog.deleteMany({ where: inOrg });
  await db.pendingSalePayment.deleteMany({ where: inOrg });
  await db.pendingSaleItem.deleteMany({ where: inOrg });
  await db.pendingSale.deleteMany({ where: inOrg });
  await db.stockMovement.deleteMany({ where: inOrg });
  await db.purchaseItem.deleteMany({ where: inOrg });
  await db.purchase.deleteMany({ where: inOrg });
  await db.supplier.deleteMany({ where: inOrg });
  await db.saleItem.deleteMany({ where: { sale: inOrg } });
  await db.sale.deleteMany({ where: inOrg });
  await db.cashShift.deleteMany({ where: inOrg });
  await db.cashRegister.deleteMany({ where: inOrg });
  await db.product.deleteMany({ where: inOrg });
  await db.seller.deleteMany({ where: inOrg });
  await db.invitation.deleteMany({ where: inOrg });
  await db.membership.deleteMany({ where: inOrg });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where: inOrg });
  await db.organization.delete({ where: { id: organizationId } });
  await db.$disconnect();
});

test('iniciar sesión deja una fila con actor, organización y origen', async () => {
  const row = await auditRow('auth.login', { actorUserId: owner.id });
  assert.equal(row.action, 'LOGIN');
  assert.equal(row.targetType, 'session');
  assert.equal(row.userAgent, TAG);
  assert.match(row.ipAddress ?? '', /^10\.27\.0\./);
});

test('cerrar sesión deja una fila con actor y organización', async () => {
  const member = await createMember('salida', 'ADMIN');
  const cookie = await signIn(member.email);
  await call('/sign-out', {}, cookie);
  const row = await auditRow('auth.logout', { actorUserId: member.id });
  assert.equal(row.action, 'LOGOUT');
});

test('invitar y revocar la invitación dejan sus filas', async () => {
  const email = `${TAG}-revocado@pos.test`;
  const created = await createInvitation({ email, storeId });
  assert.equal(created.status, 201, created.message);
  const invitationId = created.data!.id;

  const invited = await auditRow('invitation.created', { actorUserId: owner.id, targetId: invitationId });
  assert.equal(invited.storeId, storeId);
  assert.deepEqual(invited.newValues, { role: 'ADMIN', storeId });

  assert.equal((await cancelInvitation(invitationId)).status, 200);
  const cancelled = await auditRow('invitation.cancelled', { actorUserId: owner.id, targetId: invitationId });
  assert.deepEqual(cancelled.oldValues, { role: 'ADMIN', storeId });
});

test('aceptar una invitación deja una fila con el invitado como actor', async () => {
  const email = `${TAG}-invitado@pos.test`;
  const created = await createInvitation({ email, storeId });
  const invitationId = created.data!.id;

  const cookie = await call('/sign-up/email', { name: 'Invitado', email, password: PASSWORD });
  const user = await db.user.findFirstOrThrow({ where: { email } });
  userIds.push(user.id);
  await call('/organization/accept-invitation', { invitationId }, cookie);

  const row = await auditRow('invitation.accepted', { actorUserId: user.id, targetId: invitationId });
  assert.equal(row.storeId, storeId);
  assert.deepEqual(row.newValues, { role: 'ADMIN', storeId, invitedBy: owner.id });
});

test('cambiar el rol de un miembro suspendido también queda registrado', async () => {
  const member = await createMember('suspendido', 'ADMIN');
  await db.membership.updateMany({ where: { userId: member.id }, data: { status: 'REVOKED' } });
  assert.equal((await updateUser(member.id, { role: 'OWNER' })).status, 200);
  const row = await auditRow('user.updated', { targetId: member.id });
  assert.deepEqual(row.oldValues, { role: 'ADMIN' });
});

test('cambiar el rol de un miembro deja el rol anterior y el nuevo', async () => {
  const member = await createMember('rol', 'ADMIN');
  const result = await updateUser(member.id, { role: 'OWNER' });
  assert.equal(result.status, 200, result.message);

  const row = await auditRow('user.updated', { targetId: member.id });
  assert.equal(row.actorUserId, owner.id);
  assert.equal(row.action, 'UPDATE');
  assert.equal(row.theme, 'USERS');
  assert.deepEqual(row.oldValues, { role: 'ADMIN' });
  assert.deepEqual(row.newValues, { role: 'OWNER' });

  await updateUser(member.id, { role: 'OWNER' });
  await auditRow('user.updated', { targetId: member.id });
});

test('cambiar la contraseña de un miembro queda registrado sin la contraseña', async () => {
  const member = await createMember('clave', 'ADMIN');
  await signIn(member.email);
  const newPassword = 'Secreta#Nueva2026';

  assert.equal((await updateUser(member.id, { name: `${TAG} clave` })).status, 200);
  assert.equal(await db.auditLog.count({ where: { targetId: member.id } }), 0, 'guardar el mismo nombre no deja registro');
  const result = await updateUser(member.id, { password: newPassword });
  assert.equal(result.status, 200, result.message);

  const row = await auditRow('user.password_changed', { targetId: member.id });
  assert.equal(row.actorUserId, owner.id);
  assert.equal(row.action, 'PASSWORD_CHANGE');
  assert.equal(row.targetType, 'user');
  assert.deepEqual(row.newValues, { closedSessions: 1, disconnectedAssistants: 0 });
  assert.equal(row.oldValues, null);
  const account = await db.account.findFirstOrThrow({ where: { userId: member.id } });
  const stored = JSON.stringify({ ...row, sequence: String(row.sequence) });
  assert.ok(!stored.includes(newPassword) && !stored.includes(account.password!));
});

test('dar de baja a un miembro queda registrado y se lee en la pantalla (#402)', async () => {
  const member = await createMember('baja', 'ADMIN');
  const result = await softDeleteUser(member.id);
  assert.equal(result.status, 200, result.message);

  const row = await auditRow('user.removed', { targetId: member.id });
  assert.equal(row.actorUserId, owner.id);
  assert.equal(row.action, 'SOFT_DELETE');
  assert.equal(row.storeId, storeId);
  assert.deepEqual(row.oldValues, { role: 'ADMIN', storeId });
  assert.equal(row.newValues, null);

  const screen = await getAuditLogs({ page: 1, limit: 50 });
  const entry = screen.data?.entries.find((item) => item.id === row.id);
  assert.equal(entry?.eventLabel, 'Usuario dado de baja');
  assert.equal(entry?.description, `${TAG} baja · Administrador`);
});

test('editar un producto deja solo lo que cambió, y guardar sin cambios no deja nada (#600)', async () => {
  const product = await createProductRow('precio');
  assert.equal((await updateProduct(product.id, { name: `${TAG}-precio-2` })).status, 200);
  assert.equal((await updateProduct(product.id, { salePrice: 1200 })).status, 200);
  assert.equal((await updateProduct(product.id, { salePrice: 1200 })).status, 200);

  const rows = await auditRows('product.updated', { targetId: product.id });
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.actorUserId === owner.id && row.theme === 'CATALOG'));
  assert.deepEqual(rows.map((row) => [row.oldValues, row.newValues]), [
    [{ name: `${TAG}-precio` }, { name: `${TAG}-precio-2` }],
    [{ salePrice: 1000 }, { salePrice: 1200 }],
  ]);
  assert.equal((await auditRows('product.price_changed', { targetId: product.id })).length, 0);
});

test('registrar un movimiento manual de stock deja su fila', async () => {
  const product = await createProductRow('movimiento');
  const created = await createStockMovement({ productId: product.id, type: 'OUT', quantity: 3, reason: 'Merma' });
  assert.equal(created.status, 201, created.message);
  const movement = await db.stockMovement.findFirstOrThrow({ where: { productId: product.id } });
  const row = await auditRow('stock_movement.created', { targetId: movement.id });
  assert.equal(row.actorUserId, owner.id);
  assert.equal(row.theme, 'INVENTORY');
  assert.equal(row.targetType, 'stock_movement');
  assert.equal(row.oldValues, null);
  assert.deepEqual(row.newValues, {
    productId: product.id, storeId: movement.storeId, type: 'OUT', quantity: 3,
    previousStock: 20, newStock: 17, reason: 'Merma', reference: null,
  });
});

test('recibir y cancelar una compra dejan su número, y cancelar el motivo (#394)', async () => {
  const product = await createProductRow('comprado');
  const supplier = await db.supplier.create({ data: { organizationId, name: `${TAG}-proveedor` } });
  const order = async () => {
    const created = await createPurchase({ supplierId: supplier.id }, [{ productId: product.id, quantity: 2, unitPrice: 600 }]);
    assert.equal(created.status, 201, created.message);
    return created.data!;
  };
  const received = await order();
  const cancelled = await order();

  assert.equal((await receivePurchase(received.id)).status, 200);
  assert.equal((await cancelPurchase(cancelled.id, 'No llegó')).status, 200);

  const receipt = await auditRow('purchase.received', { targetId: received.id });
  assert.equal(receipt.actorUserId, owner.id);
  assert.deepEqual(receipt.newValues, { status: 'RECEIVED', purchaseNumber: received.purchaseNumber, total: 1200 });
  const cancellation = await auditRow('purchase.cancelled', { targetId: cancelled.id });
  assert.deepEqual(cancellation.newValues, {
    status: 'CANCELLED', purchaseNumber: cancelled.purchaseNumber, total: 1200, reason: 'No llegó',
  });
});

test('recibir una compra desde la web deja el mismo costo promedio que la app y el cambio en la Auditoría (#598)', async () => {
  const product = await db.product.create({
    data: { organizationId, name: `${TAG}-promedio`, costPrice: 1000, salePrice: 2000, currentStock: 10 },
  });
  const supplier = await db.supplier.create({ data: { organizationId, name: `${TAG}-proveedor-promedio` } });
  const created = await createPurchase({ supplierId: supplier.id }, [{ productId: product.id, quantity: 10, unitPrice: 1400 }]);
  assert.equal(created.status, 201, created.message);

  assert.equal((await receivePurchase(created.data!.id)).status, 200);

  const stored = await db.product.findUniqueOrThrow({ where: { id: product.id } });
  assert.deepEqual([stored.currentStock, stored.costPrice.toNumber()], [20, 1200]);
  const receipt = await auditRow('purchase.received', { targetId: created.data!.id });
  assert.deepEqual(receipt.metadata, { event: 'purchase.received', channel: 'WEB' });
  assert.deepEqual(receipt.newValues, {
    status: 'RECEIVED',
    purchaseNumber: created.data!.purchaseNumber,
    total: 14000,
    costChanges: [{ productId: product.id, previousCost: 1000, newCost: 1200 }],
  });
});

test('anular una venta deja el antes y el después del estado y la nota, y el motivo', async () => {
  const product = await createProductRow('anulada');
  const sale = await sell(product.id);
  const result = await cancelSale(sale.id, 'Cliente desistió');
  assert.equal(result.status, 200, result.message);

  const row = await auditRow('sale.cancelled', { targetId: sale.id });
  assert.equal(row.actorUserId, owner.id);
  assert.equal(row.storeId, storeId);
  assert.equal(row.theme, 'SALES');
  assert.deepEqual(row.oldValues, { status: 'PENDING', cancelledAt: null, notes: null });
  const after = row.newValues as Record<string, unknown>;
  assert.match(String(after.cancelledAt), /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(
    { ...after, cancelledAt: null },
    { status: 'CANCELLED', cancelledAt: null, notes: '\nCANCELADO: Cliente desistió', reason: 'Cliente desistió' },
  );
});

test('vender a precio de lista no registra descuento; por debajo sí, con lista y aplicado', async () => {
  const product = await createProductRow('descuento');
  const full = await sell(product.id);
  assert.equal(
    await db.auditLog.count({ where: { targetId: full.id, metadata: { path: ['event'], equals: 'sale.discount_applied' } } }),
    0,
  );

  const sale = await sell(product.id, 900);
  const row = await auditRow('sale.discount_applied', { targetId: sale.id });
  assert.equal(row.actorUserId, owner.id);
  assert.equal(row.storeId, storeId);
  assert.deepEqual(row.oldValues, { items: [{ productId: product.id, unitPrice: 1000 }] });
  assert.deepEqual(row.newValues, { items: [{ productId: product.id, quantity: 2, unitPrice: 900 }] });
});

test('enviar una venta para aprobación y retirarla dejan quién la pidió y quién la retiró', async () => {
  const admin = await createMember('pide', 'ADMIN');
  const register = await db.cashRegister.create({ data: { organizationId, storeId, name: `${TAG}-caja-pide` } });
  await db.cashShift.create({ data: { organizationId, cashRegisterId: register.id, openedById: admin.id, base: 0 } });
  const product = await db.product.create({
    data: { organizationId, name: `${TAG}-sin-stock`, costPrice: 600, salePrice: 1000, currentStock: 1 },
  });
  request.headers = new Headers({ cookie: await signIn(admin.email) });
  try {
    const sent = await requestSaleApproval({
      saleData: { storeId, sellerId, status: 'PENDING', dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
      saleItems: [{ productId: product.id, quantity: 3 }],
    });
    assert.equal(sent.status, 201, sent.message);
    const requested = await auditRow('sale.approval_requested', { targetId: sent.data!.id });
    assert.equal(requested.actorUserId, admin.id);
    assert.equal(requested.storeId, storeId);
    const values = requested.newValues as Record<string, unknown>;
    assert.equal(values.total, 3000);
    assert.equal(values.status, 'PENDING');
    assert.equal(values.storeId, storeId);
    assert.deepEqual(values.items, [{ productId: product.id, unitMeasureId: null, quantity: 3, unitPrice: 1000, subtotal: 3000 }]);
    assert.deepEqual(values.shortages, [{ productId: product.id, requested: 3, available: 1 }]);

    const withdrawn = await withdrawPendingSale(sent.data!.id);
    assert.equal(withdrawn.status, 200, withdrawn.message);
    const row = await auditRow('sale.approval_withdrawn', { targetId: sent.data!.id });
    assert.equal(row.actorUserId, admin.id);
    assert.deepEqual(row.oldValues, { status: 'PENDING' });
    assert.deepEqual(row.newValues, { status: 'CANCELLED', reason: 'Retirada por quien la pidió' });
  } finally {
    request.headers = new Headers({ cookie: ownerCookie });
  }
});

test('el propietario consulta solo los eventos de su organización; el administrador no consulta', async () => {
  const foreignOrg = await db.organization.create({ data: { name: `${TAG}-ajena`, email: `${TAG}-ajena@pos.test` } });
  await db.auditLog.create({
    data: { organizationId: foreignOrg.id, action: 'UPDATE', metadata: { event: 'sale.cancelled' } },
  });

  const result = await getAuditLogs({ limit: 200 });
  assert.equal(result.status, 200, result.message);
  const own = await db.auditLog.count({ where: { organizationId } });
  assert.equal(result.data!.total, own);
  const ids = result.data!.entries.map((entry) => entry.id);
  assert.equal(await db.auditLog.count({ where: { id: { in: ids }, organizationId: { not: organizationId } } }), 0);

  const login = result.data!.entries.find((entry) => entry.event === 'auth.login' && entry.user?.name === `${TAG} owner`);
  assert.ok(login, 'la consulta trae el nombre del actor');
  assert.equal(login.channel, 'WEB');
  const price = result.data!.entries.find((entry) => entry.event === 'product.updated');
  assert.equal(price?.channel, 'WEB');
  assert.equal(price?.eventLabel, 'Producto modificado');
  assert.ok(price?.description.startsWith(`${TAG}-precio-2: `), price?.description);

  const admin = await createMember('consulta', 'ADMIN');
  request.headers = new Headers({ cookie: await signIn(admin.email) });
  try {
    assert.equal((await getAuditLogs()).status, 403);
  } finally {
    request.headers = new Headers({ cookie: ownerCookie });
    await db.auditLog.deleteMany({ where: { organizationId: foreignOrg.id } });
    await db.organization.delete({ where: { id: foreignOrg.id } });
  }
});

test('un evento del asistente muestra el dominio de su clientId junto al nombre que él mismo eligió (#335)', async () => {
  const write = (clientId: unknown, event: string) =>
    db.auditLog.create({
      data: {
        organizationId,
        actorUserId: owner.id,
        action: 'CREATE',
        metadata: { event, channel: 'ASSISTANT', assistant: { clientId: String(clientId), name: 'Claude' } },
      },
    });
  const impostor = await write('https://impostor.example.net/oauth/claude.json', 'assistant.sale_created');
  const odd = await write('no-es-una-url', 'assistant.payment_added');

  const result = await getAuditLogs({ limit: 200 });
  assert.equal(result.status, 200, result.message);
  const entryOf = (id: string) => result.data!.entries.find((entry) => entry.id === id);
  assert.deepEqual(entryOf(impostor.id)?.assistant, { name: 'Claude', domain: 'impostor.example.net' });
  assert.equal(entryOf(odd.id)?.assistant?.domain, null);
});

test('una venta con una línea bajo la lista y otra por encima deja un evento por cada caso (#335)', async () => {
  const cheaper = await createProductRow('rebajado');
  const dearer = await createProductRow('subido');
  const result = await createSale({
    saleData: { storeId, sellerId, status: 'PENDING', dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    saleItems: [
      { productId: cheaper.id, quantity: 2, unitPrice: 900 },
      { productId: dearer.id, quantity: 3, unitPrice: 1100 },
    ],
  });
  assert.equal(result.status, 201, result.message);
  const sale = result.data!;

  const discount = await auditRow('sale.discount_applied', { targetId: sale.id });
  const raise = await auditRow('sale.price_raised', { targetId: sale.id });
  assert.equal(raise.actorUserId, owner.id);
  assert.deepEqual(discount.oldValues, { items: [{ productId: cheaper.id, unitPrice: 1000 }] });
  assert.deepEqual(discount.newValues, { items: [{ productId: cheaper.id, quantity: 2, unitPrice: 900 }] });
  assert.deepEqual(raise.oldValues, { items: [{ productId: dearer.id, unitPrice: 1000 }] });
  assert.deepEqual(raise.newValues, { items: [{ productId: dearer.id, quantity: 3, unitPrice: 1100 }] });
});
