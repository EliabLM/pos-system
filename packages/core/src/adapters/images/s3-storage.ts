import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { assertValidKey, isValidKey } from '../../domain/image-keys.js';
import { WEBP, type ListableImageStorage, type ListedImage, type StoredImage } from './storage.js';

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** `NoSuchKey`, `NotFound` or a bare 404 (a HEAD has no body to name it). */
const isNotFound = (error: unknown) =>
  error instanceof S3ServiceException &&
  (error.name === 'NoSuchKey' || error.name === 'NotFound' || error.$metadata.httpStatusCode === 404);

/**
 * The object that remembers a deleted image, next to where it was. Not an image
 * key, so it is never served.
 */
const deletionMark = (key: string) => `${key}.deleted`;

/**
 * OCI Object Storage through its S3-compatible API (ADR 0005), with Customer
 * Secret Keys. The bucket is private: images reach people only through the
 * API and the web, never by a URL of the provider.
 */
export class S3ImageStorage implements ListableImageStorage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3Config, client?: S3Client) {
    this.bucket = config.bucket;
    this.client =
      client ??
      new S3Client({
        endpoint: config.endpoint,
        region: config.region,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
        // OCI answers on `<namespace>.compat.objectstorage.<region>.oraclecloud.com/<bucket>`:
        // there are no virtual-hosted bucket names.
        forcePathStyle: true,
        // OCI does not take the default CRC32 checksums of recent SDKs: send and check them only when required.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        maxAttempts: 3,
      });
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    assertValidKey(key);
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: contentType, ContentLength: data.length }),
    );
  }

  async get(key: string): Promise<StoredImage | null> {
    assertValidKey(key);
    try {
      const object = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      if (!object.Body) return null;
      return { data: Buffer.from(await object.Body.transformToByteArray()), contentType: object.ContentType ?? WEBP };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    assertValidKey(key);
    return this.objectExists(key);
  }

  async delete(key: string): Promise<void> {
    assertValidKey(key);
    // The mark first: if the deletion fails halfway, deleting again finishes it.
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: deletionMark(key), Body: Buffer.alloc(0), ContentLength: 0 }),
    );
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async wasDeleted(key: string): Promise<boolean> {
    assertValidKey(key);
    return this.objectExists(deletionMark(key));
  }

  async *list(): AsyncIterable<ListedImage> {
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, ContinuationToken: token }));
      for (const { Key: key, LastModified: lastModified } of page.Contents ?? []) {
        if (isValidKey(key)) yield { key, lastModified };
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }

  private async objectExists(objectKey: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: objectKey }));
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }
}
