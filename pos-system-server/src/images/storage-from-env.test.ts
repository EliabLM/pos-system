import { describe, expect, it } from 'vitest';
import { DiskImageStorage, S3ImageStorage } from '@pos/core/images';
import { apiImageStorageFromEnv } from './storage-from-env.js';

const BUCKET = {
  S3_ENDPOINT: 'https://namespace.compat.objectstorage.sa-bogota-1.oraclecloud.com',
  S3_REGION: 'sa-bogota-1',
  S3_BUCKET: 'pos-imagenes',
  S3_ACCESS_KEY_ID: 'clave-de-prueba',
  S3_SECRET_ACCESS_KEY: 'secreto-de-prueba',
};

describe('almacenamiento de imágenes de la API', () => {
  it('con las variables del bucket usa el bucket, aunque haya carpeta', () => {
    expect(apiImageStorageFromEnv({ ...BUCKET, UPLOADS_DIR: '/tmp/fotos' })).toBeInstanceOf(S3ImageStorage);
  });

  it('sin bucket y con UPLOADS_DIR guarda en esa carpeta (desarrollo y pruebas)', () => {
    expect(apiImageStorageFromEnv({ UPLOADS_DIR: '/tmp/fotos' })).toBeInstanceOf(DiskImageStorage);
  });

  it('sin bucket ni carpeta no hay almacenamiento', () => {
    expect(apiImageStorageFromEnv({})).toBeNull();
    expect(apiImageStorageFromEnv({ UPLOADS_DIR: '  ' })).toBeNull();
  });
});
