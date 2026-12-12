import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

const MAX_SIDE = 1600;

export async function shrinkPhoto({ uri, width, height }: { uri: string; width: number; height: number }) {
  if (Math.max(width, height) <= MAX_SIDE) return uri;
  const size = width >= height ? { width: MAX_SIDE } : { height: MAX_SIDE };
  const image = await ImageManipulator.manipulate(uri).resize(size).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.WEBP, compress: 0.8 })).uri;
}
