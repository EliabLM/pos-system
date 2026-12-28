import type { PrismaClient } from '@pos/core/prisma/client';
import type { Credentials } from './auth';
import { OWNER } from './auth';

const DAY = 86_400_000;

export const PRODUCTS = [
  'Aguardiente Antioqueño sin azúcar edición especial caja por doce botellas 750 ml',
  'Ron Viejo de Caldas Gran Reserva Especial quince años en estuche de colección XL',
  'Whisky escocés de malta añejado dieciocho años botella de un litro con dos vasos',
  'Cerveza artesanal de temporada paquete por veinticuatro unidades surtidas frías',
];

const CUSTOMERS = [
  ['María Fernanda del Carmen Auxiliadora', 'Rodríguez Villavicencio de los Santos Acevedo', 'compras.distribuidora.villavicencio@correo.example'],
  ['Distribuidora y Comercializadora Mayorista', 'Los Comuneros del Oriente Colombiano S.A.S.', 'facturacion@loscomunerosdeloriente.example'],
  ['Juan Sebastián Alejandro de Jesús', 'Echeverri Montoya Bustamante y Compañía Ltda.', 'juansebastian.echeverri@correo.example'],
] as const;

export const CUSTOMER_NAMES = CUSTOMERS.map(([firstName, lastName]) => `${firstName} ${lastName}`);

export const CATEGORIES = [
  'Licores nacionales tradicionales de destilería departamental con estampilla roja',
  'Rones añejos de reserva especial para coleccionistas y regalos de fin de año XL',
  'Whiskies escoceses e irlandeses de malta importados en presentación de estuche A',
  'BebidasFermentadasArtesanalesDeTemporadaSinEspaciosNiSeparadoresDeNingunaClaseZ',
];

export const BRANDS = [
  'Fábrica de Licores y Alcoholes del departamento de Antioquia empresa industrial A',
  'Industria Licorera de Caldas sociedad de economía mixta del orden departamental B',
  'Destilerías Unidas de las Tierras Altas de Escocia importadas por distribuidor C',
  'Cervecería Artesanal Independiente del Barrio La Candelaria en Santa Marta D.C.E',
];

export const EXPENSE_CATEGORIES = [
  'Arriendo del local comercial de la esquina con parqueadero para clientes y bodega',
  'Servicios públicos de energía, acueducto, alcantarillado, aseo e internet del mes',
  'ManoDeObraDeMantenimientoDeNeverasYCuartosFríosSinEspaciosNiSeparadoresDeNingúnTipo',
];

export const SELLER_NAME = 'Alejandra Patricia de los Ángeles Bustamante Arboleda y Restrepo Villavicencio';

export interface ReportsBusiness {
  owner: Credentials;
  organizationId: string;
  userId: string;
}

export async function createReportsBusiness(db: PrismaClient): Promise<ReportsBusiness> {
  const stamp = Date.now();
  const owner = { email: `reportes-${stamp}@pos.test`, password: OWNER.password };
  const { password } = await db.account.findFirstOrThrow({
    where: { providerId: 'credential', user: { email: OWNER.email } },
  });
  const { id: organizationId } = await db.organization.create({
    data: { name: `Licorera Reportes ${stamp}`, email: owner.email },
  });
  const { id: storeId } = await db.store.create({
    data: {
      organizationId,
      name: 'Supermercado y Licorera La Gran Esquina del Barrio',
      address: 'Calle 1 # 2-3',
      saleNumberPrefix: 'LR',
    },
  });
  const { id: userId } = await db.user.create({
    data: { email: owner.email, name: 'Propietaria de la Licorera', emailVerified: true },
  });
  await db.account.create({ data: { userId, providerId: 'credential', accountId: userId, password } });
  await db.membership.create({
    data: { userId, organizationId, role: 'OWNER', defaultStoreId: storeId, acceptedAt: new Date() },
  });
  const { id: sellerId } = await db.seller.create({
    data: { organizationId, userId, name: SELLER_NAME },
  });
  const { id: cashRegisterId } = await db.cashRegister.create({
    data: { organizationId, storeId, name: 'Caja principal' },
  });
  const { id: shiftId } = await db.cashShift.create({
    data: { organizationId, cashRegisterId, openedById: userId, openedAt: new Date(), base: 100_000 },
  });
  const paymentMethodIds: string[] = [];
  for (const [name, type] of [
    ['Transferencia a la cuenta de ahorros del negocio', 'TRANSFER'],
    ['Efectivo', 'CASH'],
  ] as const) {
    const method = await db.paymentMethod.create({ data: { organizationId, name, type } });
    paymentMethodIds.push(method.id);
  }
  const productIds: string[] = [];
  for (const [index, name] of PRODUCTS.entries()) {
    const category = await db.category.create({
      data: { organizationId, name: CATEGORIES[index] },
    });
    const brand = await db.brand.create({ data: { organizationId, name: BRANDS[index] } });
    const product = await db.product.create({
      data: {
        organizationId,
        name,
        sku: `REP-${index + 1}-${stamp}`,
        categoryId: category.id,
        brandId: brand.id,
        costPrice: 8_250_000,
        salePrice: 12_345_000,
        currentStock: index === 0 ? 0 : 345,
        minStock: 10,
      },
    });
    productIds.push(product.id);
    await db.stockMovement.create({
      data: {
        organizationId,
        productId: product.id,
        storeId,
        userId,
        type: 'IN',
        quantity: 1_345,
        previousStock: 0,
        newStock: 1_345,
        reason: 'Inventario inicial del negocio',
      },
    });
  }
  const customerIds: string[] = [];
  for (const [firstName, lastName, email] of CUSTOMERS) {
    const customer = await db.customer.create({ data: { organizationId, firstName, lastName, email } });
    customerIds.push(customer.id);
  }
  let saleNumber = 0;
  for (const daysAgo of [0, 3, 40, 75]) {
    for (const [index, customerId] of customerIds.entries()) {
      saleNumber += 1;
      const date = new Date(Date.now() - daysAgo * DAY);
      const productId = productIds[(saleNumber + index) % productIds.length];
      const quantity = 40 + saleNumber;
      const total = quantity * 12_345_000;
      const sale = await db.sale.create({
        data: {
          organizationId,
          storeId,
          saleNumber: `LR-${String(saleNumber).padStart(6, '0')}`,
          customerId,
          userId,
          sellerId,
          shiftId,
          subtotal: total,
          total,
          saleDate: date,
          paidDate: date,
        },
      });
      await db.saleItem.create({
        data: { organizationId, saleId: sale.id, productId, quantity, unitPrice: 12_345_000, unitCost: 8_250_000, subtotal: total },
      });
      await db.salePayment.create({
        data: {
          organizationId,
          saleId: sale.id,
          paymentMethodId: paymentMethodIds[index % paymentMethodIds.length],
          shiftId,
          amount: total,
          paymentDate: date,
        },
      });
      await db.stockMovement.create({
        data: {
          organizationId,
          productId,
          storeId,
          userId,
          type: 'OUT',
          quantity,
          previousStock: 1_345,
          newStock: 1_345 - quantity,
          reason: 'Venta',
          createdAt: date,
        },
      });
    }
  }
  const today = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  for (const [index, name] of EXPENSE_CATEGORIES.entries()) {
    const category = await db.expenseCategory.create({ data: { organizationId, name } });
    await db.expense.create({
      data: {
        organizationId,
        expenseDate: new Date(`${today}T00:00:00.000Z`),
        categoryId: category.id,
        amount: 3_500_000 - index * 1_000_000,
        paymentMethodId: paymentMethodIds[0],
        createdById: userId,
      },
    });
  }
  return { owner, organizationId, userId };
}

export async function removeReportsBusiness(db: PrismaClient, business: ReportsBusiness): Promise<void> {
  const where = { organizationId: business.organizationId };
  await db.stockMovement.deleteMany({ where });
  await db.salePayment.deleteMany({ where });
  await db.receivableWriteOff.deleteMany({ where });
  await db.saleItem.deleteMany({ where });
  await db.sale.deleteMany({ where });
  await db.cashShift.deleteMany({ where });
  await db.cashRegister.deleteMany({ where });
  await db.seller.deleteMany({ where });
  await db.product.deleteMany({ where });
  await db.unitMeasure.deleteMany({ where });
  await db.category.deleteMany({ where });
  await db.brand.deleteMany({ where });
  await db.customer.deleteMany({ where });
  await db.supplierPayment.deleteMany({ where });
  await db.purchase.deleteMany({ where });
  await db.supplier.deleteMany({ where });
  await db.loanPayment.deleteMany({ where });
  await db.loan.deleteMany({ where });
  await db.expense.deleteMany({ where });
  await db.expenseCategory.deleteMany({ where });
  await db.paymentMethod.deleteMany({ where });
  await db.auditLog.deleteMany({ where });
  await db.idempotencyKey.deleteMany({ where });
  await db.session.deleteMany({ where: { userId: business.userId } });
  await db.membership.deleteMany({ where });
  await db.account.deleteMany({ where: { userId: business.userId } });
  await db.user.deleteMany({ where: { id: business.userId } });
  await db.store.deleteMany({ where });
  await db.organization.deleteMany({ where: { id: business.organizationId } });
}
