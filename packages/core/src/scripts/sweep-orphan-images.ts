/**
 * Deletes from the bucket the product images that no product uses, uploaded
 * more than 24 hours ago (#384). There is no scheduler in the project: Ops runs
 * it, inside the API's container, which already has DATABASE_URL and the S3_*
 * variables (docs/deployment/imagenes-producto.md).
 *
 *   node /app/packages/core/dist/scripts/sweep-orphan-images.js            only lists
 *   node /app/packages/core/dist/scripts/sweep-orphan-images.js --delete   deletes
 *
 * Exit code 0 when nothing failed, 1 otherwise (run it again: it is idempotent).
 */
// Only what sweeping needs: not the image processing (sharp).
import { S3_VARIABLES, imageStorageFromEnv } from '../adapters/images/config.js';
import { sweepOrphanImages } from '../adapters/images/sweep.js';
// Every organization: the bucket is shared by all of them.
import { systemDb } from '../adapters/prisma/db.js';

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--delete')) {
    console.error('Uso: sweep-orphan-images.js [--delete]');
    return 1;
  }
  const apply = args.includes('--delete');
  const bucket = imageStorageFromEnv();
  if (!bucket) {
    console.error(`Faltan las variables del bucket: ${S3_VARIABLES.join(', ')}.`);
    return 1;
  }
  if (!process.env.DATABASE_URL) {
    console.error('Falta DATABASE_URL.');
    return 1;
  }

  console.warn(`Buscando imágenes sin producto en el bucket ${process.env.S3_BUCKET}…`);
  try {
    const summary = await sweepOrphanImages(systemDb, bucket, { apply });
    for (const key of summary.orphans) console.warn(`  sin producto  ${key}`);
    for (const { key, error } of summary.failed) console.error(`Falló ${key}: ${error}`);
    console.warn(
      `Sin producto: ${summary.orphans.length}. Borradas: ${summary.deleted}. En uso: ${summary.referenced}. Recientes: ${summary.recent}. De organizaciones desconocidas: ${summary.unknownOrganization}. Fallidas: ${summary.failed.length}.`,
    );
    if (!apply && summary.orphans.length > 0) console.warn('No se borró nada. Para borrarlas, repite con --delete.');
    return summary.failed.length === 0 ? 0 : 1;
  } finally {
    await systemDb.$disconnect();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error('No se pudo barrer:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
