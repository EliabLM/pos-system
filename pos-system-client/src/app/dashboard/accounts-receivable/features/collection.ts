import type { CollectionMessage } from '@pos/dto-types';

export type CollectionPreview = CollectionMessage;
export type CollectionWarning = CollectionMessage['warnings'][number];

export const noPhoneText = 'Para cobrarle por WhatsApp, agrégale un celular de 10 dígitos en su ficha.';

export const collectionOpenLabel = (warnings: readonly unknown[]): string =>
  warnings.length > 0 ? 'Abrir de todos modos' : 'Abrir WhatsApp';

export const collectionOpenedText = (firstName: string): string =>
  `Se abrió WhatsApp con el mensaje para ${firstName}. Revísalo y envíalo desde allí.`;

export const editCustomerPath = ({ firstName, lastName }: { firstName: string; lastName: string }): string =>
  `/dashboard/customers?buscar=${encodeURIComponent(`${firstName} ${lastName}`.trim())}`;

export const collectionTargetOf = (customer: { id: string } | null, balance: number): string | null =>
  customer && balance > 0 ? customer.id : null;

export type CollectionPanel = 'loading' | 'error' | 'ready' | 'unavailable';

export const collectionPanelOf = ({
  data,
  isError,
}: {
  data: Pick<CollectionMessage, 'unavailable' | 'url' | 'message'> | undefined;
  isError: boolean;
}): CollectionPanel => {
  if (isError) return 'error';
  if (!data) return 'loading';
  if (data.unavailable || !data.url || !data.message) return 'unavailable';
  return 'ready';
};

export const collectionErrorText = 'No se pudo preparar el mensaje de cobro.';
export const collectionRecordFailedText =
  'Se abrió WhatsApp, pero no se pudo anotar que se escribió hoy. El aviso de un segundo mensaje puede faltar.';
