import * as ImagePicker from 'expo-image-picker';

import { shrinkPhoto } from './shrink-photo';

const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };

export type PhotoSource = 'camera' | 'library';

export class PhotoProblem extends Error {}

export async function pickPhoto(source: PhotoSource, onPicked: () => void): Promise<string | null> {
  let photo: ImagePicker.ImagePickerAsset | undefined;
  try {
    if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      throw new PhotoProblem('POS Ágil no tiene permiso para usar la cámara. Actívalo en los ajustes del teléfono.');
    }
    const launch = source === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    photo = (await launch(OPTIONS)).assets?.[0];
  } catch (error) {
    throw error instanceof PhotoProblem ? error : new PhotoProblem('No se pudo abrir la cámara o la galería');
  }
  if (!photo) return null;
  onPicked();
  try {
    return await shrinkPhoto(photo);
  } catch {
    throw new PhotoProblem('No se pudo preparar la foto. Intenta con otra');
  }
}
