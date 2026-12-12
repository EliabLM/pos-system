import { stat } from 'node:fs/promises';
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
