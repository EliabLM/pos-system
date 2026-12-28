import type { CollectionMessage } from '@pos/dto-types';

export type CollectionWarning = CollectionMessage['warnings'][number];

export const noPhoneText = 'Para cobrarle por WhatsApp, agrégale un celular de 10 dígitos en su ficha.';
export const collectionErrorText = 'No se pudo preparar el mensaje de cobro.';
export const collectionUnavailableText = 'Este cliente ya no tiene un celular válido o saldo por cobrar en lo que ves. Cierra y revisa su cuenta.';
export const noWhatsAppTitle = 'WhatsApp no está instalado en este teléfono.';
export const noWhatsAppDetail = 'Instálalo o copia el mensaje y envíalo por otro medio.';
export const collectionHint = 'Lo puedes cambiar en WhatsApp antes de enviarlo. POS no envía nada.';
export const collectionRecordFailedText =
  'Se abrió WhatsApp, pero no se pudo anotar que se escribió hoy. El aviso de un segundo mensaje puede faltar.';

export const collectionOpenLabel = (warnings: readonly unknown[]): string =>
  warnings.length > 0 ? 'Abrir de todos modos' : 'Abrir WhatsApp';

export const collectionOpenedText = (firstName: string): string => `Se abrió WhatsApp con el mensaje para ${firstName}.`;

export const collectionTargetOf = (customer: { id: string } | null, balance: number): string | null =>
  customer && balance > 0 ? customer.id : null;

export const whatsAppLink = ({ phone, message }: { phone: string; message: string }): string =>
  `whatsapp://send?phone=${phone}&text=${encodeURIComponent(message)}`;

export type CollectionPanel = 'loading' | 'error' | 'ready' | 'unavailable';

export const collectionPanelOf = ({
  data,
  isError,
}: {
  data: Pick<CollectionMessage, 'unavailable' | 'phone' | 'message'> | undefined;
  isError: boolean;
}): CollectionPanel => {
  if (isError) return 'error';
  if (!data) return 'loading';
  if (data.unavailable || !data.phone || !data.message) return 'unavailable';
  return 'ready';
};
