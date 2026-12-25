import type { PrismaClient } from '../../generated/prisma/client.js';
import { isPaymentReceiptKey, isStoredImageKey } from '../../domain/image-keys.js';
import type { ListableImageStorage } from './storage.js';

export const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

export interface SweepSummary {
  orphans: string[];
  deleted: number;
  referenced: number;
  recent: number;
  unknownOrganization: number;
  failed: { key: string; error: string }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function sweepOrphanImages(
  db: Pick<PrismaClient, 'product' | 'organization' | 'paymentReceipt'>,
  storage: ListableImageStorage,
  { apply, now = new Date() }: { apply: boolean; now?: Date },
): Promise<SweepSummary> {
  const summary: SweepSummary = { orphans: [], deleted: 0, referenced: 0, recent: 0, unknownOrganization: 0, failed: [] };
  const organizations = new Map<string, boolean>();
  const knows = async (id: string) => {
    let known = organizations.get(id);
    if (known === undefined) {
      known = UUID.test(id) && (await db.organization.findFirst({ where: { id }, select: { id: true } })) !== null;
      organizations.set(id, known);
    }
    return known;
  };

  for await (const { key, lastModified } of storage.list()) {
    if (!isStoredImageKey(key)) continue;
    if (!lastModified || now.getTime() - lastModified.getTime() < ORPHAN_AGE_MS) {
      summary.recent += 1;
      continue;
    }
    const [organizationId = '', , fileName = ''] = key.split('/');
    try {
      if (!(await knows(organizationId))) {
        summary.unknownOrganization += 1;
        continue;
      }
      const inUse = async () =>
        isPaymentReceiptKey(key)
          ? (await db.paymentReceipt.findFirst({ where: { storageKey: key }, select: { id: true } })) !== null
          : (await db.product.findFirst({ where: { image: { contains: fileName } }, select: { id: true } })) !== null;
      if ((await inUse()) || (apply && (await inUse()))) {
        summary.referenced += 1;
        continue;
      }
      summary.orphans.push(key);
      if (apply) {
        await storage.delete(key);
        summary.deleted += 1;
      }
    } catch (error) {
      summary.failed.push({ key, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return summary;
}
