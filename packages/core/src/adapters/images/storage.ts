import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { assertValidKey } from '../../domain/image-keys.js';

export interface StoredImage {
  data: Buffer;
  contentType: string;
}

/**
 * Where product images live (ADR 0005). The web and the API depend only on
 * this port: OCI Object Storage in production (`S3ImageStorage`), memory in
 * the tests. Every method takes a key already valid (`isValidKey`).
 */
export interface ImageStorage {
  /** Stores `data` under `key`. Keys are never reused, so it never replaces a live image. */
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  /** The image, or `null` when it does not exist. */
  get(key: string): Promise<StoredImage | null>;
  /** Whether the key exists, without reading the image. */
  exists(key: string): Promise<boolean>;
  /** Deleting a missing key is not an error. */
  delete(key: string): Promise<void>;
}

export const WEBP = 'image/webp';

/** In memory: the tests of the CI, behind the same port as the bucket. */
export class MemoryImageStorage implements ImageStorage {
  private readonly stored = new Map<string, StoredImage>();

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    assertValidKey(key);
    this.stored.set(key, { data: Buffer.from(data), contentType });
  }

  async get(key: string): Promise<StoredImage | null> {
    return this.stored.get(key) ?? null;
  }

  async exists(key: string): Promise<boolean> {
    return this.stored.has(key);
  }

  async delete(key: string): Promise<void> {
    this.stored.delete(key);
  }

  keys(): IterableIterator<string> {
    return this.stored.keys();
  }
}

/**
 * Files under `rootDir`: the volume the web used before the bucket. Kept to
 * read the images not yet copied and for local development.
 */
export class DiskImageStorage implements ImageStorage {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = path.resolve(rootDir);
  }

  private resolve(key: string): string {
    assertValidKey(key);
    const full = path.resolve(this.root, key);
    // Defense in depth: the key rules already forbid traversal.
    if (!full.startsWith(this.root + path.sep)) throw new Error('Invalid storage key');
    return full;
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    if (contentType !== WEBP) throw new Error('Content type does not match key');
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    // Write to a temp file and rename, so readers never see a partial file.
    const tmp = `${full}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, data, { mode: 0o644 });
      await rename(tmp, full);
    } catch (error) {
      await rm(tmp, { force: true });
      throw error;
    }
  }

  async get(key: string): Promise<StoredImage | null> {
    try {
      return { data: await readFile(this.resolve(key)), contentType: WEBP };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      return (await stat(this.resolve(key))).isFile();
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }
}

const isMissing = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';

/**
 * The bucket, falling back on the volume for reads: while the copy has not run,
 * images still on the volume keep showing. Writes and deletes go only to the
 * bucket; the volume is left untouched until it is retired.
 */
export class FallbackImageStorage implements ImageStorage {
  constructor(
    private readonly primary: ImageStorage,
    private readonly legacy: ImageStorage,
  ) {}

  put(key: string, data: Buffer, contentType: string): Promise<void> {
    return this.primary.put(key, data, contentType);
  }

  async get(key: string): Promise<StoredImage | null> {
    return (await this.primary.get(key)) ?? this.legacy.get(key);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.primary.exists(key)) || this.legacy.exists(key);
  }

  delete(key: string): Promise<void> {
    return this.primary.delete(key);
  }
}
