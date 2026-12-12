import sharp from 'sharp';

sharp.concurrency(1);
sharp.cache(false);

export type DetectedImageType = 'jpeg' | 'png' | 'webp';

export const MAX_IMAGE_DIMENSION = 1600;
export const TARGET_OUTPUT_BYTES = 400 * 1024;
export const MAX_INPUT_MEGAPIXELS = 24;
const MAX_INPUT_PIXELS = MAX_INPUT_MEGAPIXELS * 1_000_000;
const ENCODE_STEPS: ReadonlyArray<readonly [number, number]> = [
  [MAX_IMAGE_DIMENSION, 80],
  [MAX_IMAGE_DIMENSION, 60],
  [1200, 60],
  [800, 50],
];

const DEFAULT_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function maxUploadBytes(value: string | undefined = process.env.MAX_IMAGE_UPLOAD_MB): number {
  const mb = Number(value);
  return Number.isFinite(mb) && mb > 0 ? Math.floor(mb * 1024 * 1024) : DEFAULT_MAX_UPLOAD_BYTES;
}

export function detectImageType(buf: Uint8Array): DetectedImageType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return 'png';
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) return 'webp';
  return null;
}

export class ImageTooManyPixelsError extends Error {
  constructor() {
    super('IMAGE_TOO_MANY_PIXELS');
    this.name = 'ImageTooManyPixelsError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export async function processProductImage(input: Buffer): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(input, { limitInputPixels: false }).metadata();
  if (width * height > MAX_INPUT_PIXELS) throw new ImageTooManyPixelsError();

  const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    .rotate()
    .resize({ width: MAX_IMAGE_DIMENSION, height: MAX_IMAGE_DIMENSION, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const decoded = { raw: { width: info.width, height: info.height, channels: info.channels } };

  for (const [dimension, quality] of ENCODE_STEPS) {
    const output = await sharp(data, decoded)
      .resize({ width: dimension, height: dimension, fit: 'inside', withoutEnlargement: true })
      .webp({ quality, effort: 4 })
      .toBuffer();
    if (output.length <= TARGET_OUTPUT_BYTES) return output;
  }
  throw new Error('IMAGE_TOO_COMPLEX');
}
