import type { PrismaClient } from '../../generated/prisma/client.js';
import { isValidKey } from '../../domain/image-keys.js';
import type { ListableImageStorage } from './storage.js';

/** Younger images stay: the product they were uploaded for may not be saved yet. */
export const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

export interface SweepSummary {
  /** Old enough and no product uses them: deleted, or what a run with `apply` would delete. */
  orphans: string[];
  deleted: number;
  /** A product uses them. */
  referenced: number;
  /** Uploaded less than 24 hours ago. */
  recent: number;
  /** Of an organization this database does not have: never touched. */
  unknownOrganization: number;
  failed: { key: string; error: string }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Deletes from the bucket the images no product uses, older than 24 hours
 * (#384). What it deletes cannot be recovered, so it keeps an image when in
 * doubt:
 * - any product counts, of any organization, active, inactive or deleted, with
 *   the file name anywhere in its `image` (a path or a full URL);
 * - the organization of the key must exist in `db`: pointed at another database,
 *   or at one that hides the rows (RLS), it deletes nothing;
 * - without `apply` it only says what it would delete.
 *
 * `db` must see every organization. The products are asked image by image, and
 * once more right before deleting it: a product may take it in between.
 */
export async function sweepOrphanImages(
  db: Pick<PrismaClient, 'product' | 'organization'>,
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
    if (!isValidKey(key)) continue;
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
        (await db.product.findFirst({ where: { image: { contains: fileName } }, select: { id: true } })) !== null;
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
