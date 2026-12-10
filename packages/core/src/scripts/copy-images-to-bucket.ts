/**
 * Copies the product images of the volume to the bucket, with the same keys
 * (#347). Ops runs it once after deploying with the S3_* variables; running it
 * again only copies what is missing, never what was deleted since. It never changes the volume. It ships
 * in the API's image (the web's bundles the core): a one-shot container of it
 * mounts the web's volume read-only (docs/deployment/imagenes-producto.md).
 *
 *   node /app/packages/core/dist/scripts/copy-images-to-bucket.js [directory]   (default: UPLOADS_DIR)
 *
 * Exit code 0 when nothing failed, 1 otherwise (run it again: it is idempotent).
 */
import { stat } from 'node:fs/promises';
// Only what copying needs: not the image processing (sharp).
import { S3_VARIABLES, imageStorageFromEnv } from '../adapters/images/config.js';
import { copyImagesToStorage } from '../adapters/images/copy.js';

async function main(): Promise<number> {
  const root = process.argv[2] ?? process.env.UPLOADS_DIR;
  if (!root) {
    console.error('Indica la carpeta de las imágenes (argumento o UPLOADS_DIR).');
    return 1;
  }
  if (!(await stat(root).catch(() => null))?.isDirectory()) {
    console.error(`No existe la carpeta ${root}.`);
    return 1;
  }
  const bucket = imageStorageFromEnv();
  if (!bucket) {
    console.error(`Faltan las variables del bucket: ${S3_VARIABLES.join(', ')}.`);
    return 1;
  }

  console.warn(`Copiando las imágenes de ${root} al bucket ${process.env.S3_BUCKET}…`);
  const summary = await copyImagesToStorage(root, bucket, (key, result) => {
    if (result === 'failed') console.error(`  falló     ${key}`);
  });
  for (const { key, error } of summary.failed) console.error(`Falló ${key}: ${error}`);
  console.warn(
    `Copiadas: ${summary.copied}. Ya existentes: ${summary.existing}. Borradas (no se vuelven a subir): ${summary.deleted}. Fallidas: ${summary.failed.length}. Ignoradas (no son imágenes): ${summary.ignored}.`,
  );
  return summary.failed.length === 0 ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error('No se pudo copiar:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
