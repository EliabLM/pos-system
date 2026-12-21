import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

import { announce } from '@/features/expenses/notice';

export async function copyLink(url: string) {
  const copied = await Clipboard.setStringAsync(url).catch(() => false);
  announce(copied ? 'Enlace copiado' : 'No se pudo copiar el enlace. Inténtalo de nuevo');
}

export async function shareLink(url: string) {
  await Share.share({ message: url }).catch(() => announce('No se pudo compartir el enlace. Cópialo'));
}

export function shortLink(url: string) {
  const [base = '', id = ''] = url.replace(/^https?:\/\//, '').split(/\/(?=[^/]*$)/);
  return `${base}/${id.slice(0, 4)}…${id.slice(-3)}`;
}
