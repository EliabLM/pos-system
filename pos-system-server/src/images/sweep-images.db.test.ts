import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma, systemDb } from '@pos/core/db';
import { MemoryImageStorage, sweepOrphanImages } from '@pos/core/images';
import { createApp } from '../app.js';
import { createTenantFixtures, type Tenant } from '../test/fixtures.js';

const HOUR = 60 * 60 * 1000;

describe('barrido de imágenes huérfanas del bucket', () => {
  const app = createApp({ imageStorage: null });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let clock: Date;
  let bucket: MemoryImageStorage;

  const keyOf = (organizationId: string) => `${organizationId}/products/${randomUUID()}.webp`;

  /** An image uploaded `hoursAgo`. */
  const uploaded = async (organizationId: string, hoursAgo = 25) => {
    const key = keyOf(organizationId);
    clock = new Date(Date.now() - hoursAgo * HOUR);
    await bucket.put(key, Buffer.from('webp'), 'image/webp');
    return key;
  };

  const product = (tenant: Tenant, image: string, state: { isActive?: boolean; isDeleted?: boolean } = {}) =>
    fixtures.db.product.create({
      data: {
        organizationId: tenant.organization.id,
        name: `Con foto ${randomUUID().slice(0, 8)}`,
        costPrice: 1,
        salePrice: 2,
        image,
        ...state,
        ...(state.isDeleted ? { deletedAt: new Date() } : {}),
      },
    });

  const sweep = () => sweepOrphanImages(systemDb, bucket, { apply: true });

  beforeAll(async () => {
    alpha = await fixtures.createTenant('barrido-alfa');
    beta = await fixtures.createTenant('barrido-beta');
  });
  afterAll(() => fixtures.cleanUp());
  beforeEach(() => {
    bucket = new MemoryImageStorage(() => clock);
  });

  it('borra las imágenes sin producto de más de 24 horas', async () => {
    const orphans = [await uploaded(alpha.organization.id), await uploaded(beta.organization.id, 24 * 30)];

    const summary = await sweep();

    expect(summary).toMatchObject({ deleted: 2, failed: [] });
    expect(summary.orphans.sort()).toEqual(orphans.sort());
    expect([...bucket.keys()]).toEqual([]);
    expect(await bucket.wasDeleted(orphans[0] ?? '')).toBe(true);
  });

  it.each([
    ['un producto activo', {}],
    ['un producto desactivado', { isActive: false }],
    ['un producto borrado', { isActive: false, isDeleted: true }],
  ])('nunca toca la imagen de %s', async (_, state) => {
    const key = await uploaded(alpha.organization.id);
    await product(alpha, `/api/images/${key}`, state);

    const summary = await sweep();

    expect(summary).toMatchObject({ deleted: 0, referenced: 1, orphans: [] });
    expect(await bucket.exists(key)).toBe(true);
  });

  it('nunca toca una imagen guardada en el producto como URL completa', async () => {
    const absolute = await uploaded(alpha.organization.id);
    const fromApi = await uploaded(alpha.organization.id);
    await product(alpha, `https://pos.posagil.com/api/images/${absolute}`);
    await product(alpha, `https://api.posagil.com/api/v1/images/${fromApi}?v=1`);

    expect(await sweep()).toMatchObject({ deleted: 0, referenced: 2 });
  });

  it('no borra la que un producto toma mientras el barrido la revisa', async () => {
    const key = await uploaded(alpha.organization.id);
    let taken = false;
    // The product is saved right after the first look found nobody using the image.
    const db = {
      organization: systemDb.organization,
      product: {
        findFirst: async (args: Parameters<typeof systemDb.product.findFirst>[0]) => {
          const found = await systemDb.product.findFirst(args);
          if (!taken) {
            taken = true;
            await product(alpha, `/api/images/${key}`);
          }
          return found;
        },
      },
    } as unknown as Parameters<typeof sweepOrphanImages>[0];

    const summary = await sweepOrphanImages(db, bucket, { apply: true });

    expect(summary).toMatchObject({ deleted: 0, referenced: 1, orphans: [] });
    expect(await bucket.exists(key)).toBe(true);
  });

  it('deja las de menos de 24 horas: su producto puede estar por guardarse', async () => {
    const key = await uploaded(alpha.organization.id, 23);

    expect(await sweep()).toMatchObject({ deleted: 0, recent: 1 });
    expect(await bucket.exists(key)).toBe(true);
  });

  it('sin `apply` solo dice qué borraría', async () => {
    const key = await uploaded(alpha.organization.id);

    const summary = await sweepOrphanImages(systemDb, bucket, { apply: false });

    expect(summary).toMatchObject({ deleted: 0, orphans: [key] });
    expect(await bucket.exists(key)).toBe(true);
  });

  it('no borra las de una organización que esta base no conoce', async () => {
    const foreign = await uploaded(randomUUID());
    const odd = await uploaded('otra-cosa');

    expect(await sweep()).toMatchObject({ deleted: 0, unknownOrganization: 2 });
    expect([...bucket.keys()].sort()).toEqual([foreign, odd].sort());
  });

  it('con una conexión que no ve los productos (RLS sin organización) no borra nada', async () => {
    const key = await uploaded(alpha.organization.id);
    await product(alpha, `/api/images/${key}`);
    const orphan = await uploaded(alpha.organization.id);

    expect(await sweepOrphanImages(prisma, bucket, { apply: true })).toMatchObject({ deleted: 0 });
    expect([...bucket.keys()].sort()).toEqual([key, orphan].sort());
  });

  it('una que no se puede borrar no detiene las demás y queda en el resumen', async () => {
    const stuck = await uploaded(alpha.organization.id);
    await uploaded(alpha.organization.id);
    const remove = bucket.delete.bind(bucket);
    bucket.delete = async (key) => {
      if (key === stuck) throw new Error('red caída');
      await remove(key);
    };

    expect(await sweep()).toMatchObject({ deleted: 1, failed: [{ key: stuck, error: 'red caída' }] });
  });
});
