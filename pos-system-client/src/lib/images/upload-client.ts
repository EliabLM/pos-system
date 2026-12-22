import { ApiClientError, discardImage, uploadImage, type ApiClient } from '@pos/api-client';
import { api } from '@/lib/api/client';

const SAVED_PATH = '/api/images/';
const UPLOAD_FAILED = 'No se pudo subir la imagen';

export async function uploadProductImageFile(file: File, client: ApiClient = api): Promise<string> {
  try {
    const { key } = await uploadImage(client, file, file.name);
    return `${SAVED_PATH}${key}`;
  } catch (error) {
    throw new Error(error instanceof ApiClientError && error.problem.detail ? error.problem.detail : UPLOAD_FAILED);
  }
}

export async function discardUploadedProductImage(imageUrl: string, client: ApiClient = api): Promise<void> {
  if (!imageUrl.startsWith(SAVED_PATH)) return;
  try {
    await discardImage(client, imageUrl.slice(SAVED_PATH.length));
  } catch (error) {
    console.error('Error discarding product image:', error);
  }
}
