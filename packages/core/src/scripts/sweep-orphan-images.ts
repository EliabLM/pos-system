import { S3_VARIABLES, imageStorageFromEnv } from '../adapters/images/config.js';
import { sweepOrphanImages } from '../adapters/images/sweep.js';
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
