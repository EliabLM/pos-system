import { describe, expect, it } from 'vitest';
import { S3ImageStorage, imageStorageFromEnv, s3ConfigFromEnv } from '@pos/core/images';

const ALL = {
  S3_ENDPOINT: 'https://namespace.compat.objectstorage.sa-bogota-1.oraclecloud.com',
  S3_REGION: 'sa-bogota-1',
  S3_BUCKET: 'pos-imagenes',
  S3_ACCESS_KEY_ID: 'clave-de-prueba',
  S3_SECRET_ACCESS_KEY: 'secreto-de-prueba',
};

describe('configuración del bucket de imágenes', () => {
  it('sin ninguna variable no hay bucket: la entrada sigue sin él', () => {
    expect(s3ConfigFromEnv({})).toBeNull();
    expect(imageStorageFromEnv({ S3_BUCKET: '  ' })).toBeNull();
  });

  it('con las cinco variables usa el bucket', () => {
    expect(s3ConfigFromEnv(ALL)).toEqual({
      endpoint: ALL.S3_ENDPOINT,
      region: 'sa-bogota-1',
      bucket: 'pos-imagenes',
      accessKeyId: 'clave-de-prueba',
      secretAccessKey: 'secreto-de-prueba',
    });
    expect(imageStorageFromEnv(ALL)).toBeInstanceOf(S3ImageStorage);
  });

  it('con algunas pero no todas falla y nombra las que faltan, sin mostrar valores', () => {
    const partial = { S3_ENDPOINT: ALL.S3_ENDPOINT, S3_BUCKET: ALL.S3_BUCKET, S3_ACCESS_KEY_ID: ALL.S3_ACCESS_KEY_ID };

    expect(() => s3ConfigFromEnv(partial)).toThrow(
      'Almacenamiento de imágenes incompleto: faltan S3_REGION, S3_SECRET_ACCESS_KEY',
    );
    expect(() => s3ConfigFromEnv(partial)).not.toThrow(/clave-de-prueba/);
  });
});
