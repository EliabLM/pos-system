import { IMAGE_CACHE_CONTROL, imageEtag } from '@pos/core/images';
import { getStorage, isValidKey } from '@/lib/storage';

export const runtime = 'nodejs';

/**
 * Old links (`/api/images/<key>`) keep working (#347): the image is read from
 * the bucket through the core, or from the volume while it has not been copied.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key: parts } = await params;
  const key = parts.join('/');
  if (!isValidKey(key)) return new Response('Not found', { status: 404 });

  const object = await getStorage().get(key);
  if (!object) return new Response('Not found', { status: 404 });

  const etag = imageEtag(key);
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': IMAGE_CACHE_CONTROL } });
  }

  return new Response(new Uint8Array(object.data), {
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(object.data.length),
      'Cache-Control': IMAGE_CACHE_CONTROL,
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
