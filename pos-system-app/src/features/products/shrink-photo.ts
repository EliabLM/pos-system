import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** The longest side the server stores: sending more only costs data, and over 24 MP it is rejected. */
const MAX_SIDE = 1600;

/**
 * The photo to upload: the same file when it already fits in 1600 px, or else a
 * smaller copy of it. WebP keeps the transparency of the ones that have it.
 */
export async function shrinkPhoto({ uri, width, height }: { uri: string; width: number; height: number }) {
  if (Math.max(width, height) <= MAX_SIDE) return uri;
  const size = width >= height ? { width: MAX_SIDE } : { height: MAX_SIDE };
  const image = await ImageManipulator.manipulate(uri).resize(size).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.WEBP, compress: 0.8 })).uri;
}
