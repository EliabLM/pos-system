import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AccountsReceivable, CollectionMessage, CustomerAccount, CustomerReceivable } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { renderRouter } from 'expo-router/testing-library';
import * as Sharing from 'expo-sharing';
import { Linking } from 'react-native';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, shop } from '../../../test/stubs/fake-api';

const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    create() {}
    delete() {
      for (const uri of mockFiles.keys()) if (uri.startsWith(this.uri)) mockFiles.delete(uri);
    }
  }
  class File extends Directory {
    write(bytes: Uint8Array) {
      mockFiles.set(this.uri, bytes);
    }
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } };
});

const share = jest.mocked(Sharing.shareAsync);
const copy = jest.mocked(Clipboard.setStringAsync);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let api: ReturnType<typeof fakeApi>;
let openURL: jest.SpiedFunction<typeof Linking.openURL>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const pressReady = async (name: string) => {
  await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
  await fireEvent.press(screen.getByRole('button', { name }));
};

const centro = { id: 's-Centro', name: 'Tienda Centro' };
const marta = {
  id: 'c-Marta',
  firstName: 'Marta',
  lastName: 'Gómez',
  document: '1.047.392.115',
  documentType: 'CC',
  phone: '300 482 1937',
  isActive: true,
};

const account = (fields: Partial<CustomerAccount> = {}): CustomerAccount => ({
  customer: { ...marta, createdAt: '2025-03-10T15:00:00.000Z' },
  store: null,
  summary: { balance: 250_000, overdue: 80_000, salesCount: 3, openingBalancesCount: 0, storesCount: 2, upcoming: { amount: 120_000, count: 1, from: '2026-12-28', to: '2027-01-04' } },
  debts: [
    { kind: 'SALE', saleId: 'v-V-0961', saleNumber: 'V-0961', openingBalanceId: null, saleDate: '2026-11-20', dueDate: '2026-12-12', total: 180_000, paid: 100_000, balance: 80_000, state: 'OVERDUE', store: centro },
  ],
  writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
  payments: [],
  ...fields,
});

const MESSAGE =
  'Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $250.000; $80.000 están vencidos desde el 12 de diciembre.';

const collection = (fields: Partial<CollectionMessage> = {}): CollectionMessage => ({
  customer: { id: 'c-Marta', firstName: 'Marta' },
  unavailable: null,
  phone: '573004821937',
  phoneLabel: '+57 300 482 1937',
  message: MESSAGE,
  url: `https://wa.me/573004821937?text=${encodeURIComponent(MESSAGE)}`,
  warnings: [],
  ...fields,
});

const SATURDAY = {
  kind: 'OUT_OF_HOURS' as const,
  title: 'Es sábado, 4:20 p. m.',
  detail: 'La ley de cobranza permite cobrar L–V de 7:00 a. m. a 7:00 p. m. y sábados de 8:00 a. m. a 3:00 p. m.',
};
const REPEATED = { kind: 'ALREADY_OPENED' as const, title: 'Ya le escribiste hoy a Marta.', detail: 'La ley no permite cobrar más de una vez al día.' };

const customerRow = (): CustomerReceivable => ({
  customer: marta,
  balance: 250_000,
  overdue: 80_000,
  salesCount: 3,
  openingBalancesCount: 0,
  oldestDueDate: '2026-12-12',
});

const summary: AccountsReceivable['summary'] = {
  total: 250_000,
  overdue: 80_000,
  customers: 1,
  overdueCustomers: 1,
  withoutCustomer: null,
  openingBalances: null,
  upcoming: { amount: 120_000, count: 1, from: '2026-12-28', to: '2027-01-04' },
};

async function openAccount(target = 'c-Marta') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/accounts-receivable/${target}` });
}

async function openList() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/accounts-receivable' });
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockFiles.clear();
  api = fakeApi();
  api.stores = [shop('Tienda Centro'), shop('Tienda Norte')].map((store) => ({ ...store, id: `s-${store.name.replace('Tienda ', '')}` }));
  api.receivable = { store: null, summary, customers: [customerRow()] };
  api.customerAccounts.set('c-Marta', account());
  api.collectionMessages.set('c-Marta', collection());
  serveWith(api);
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await signOut();
  queryClient.clear();
});

describe('Cobrar por WhatsApp', () => {
  it('abre el mensaje que arma la API, con el nombre, el celular y sin advertencias', async () => {
    await openAccount();
    await press('Cobrar por WhatsApp');

    expect(await screen.findByRole('header', { name: 'Cobrar por WhatsApp' })).toBeTruthy();
    expect(screen.getByText('Marta Gómez · +57 300 482 1937')).toBeTruthy();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.getByText('Lo puedes cambiar en WhatsApp antes de enviarlo. POS no envía nada.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Abrir WhatsApp' })).toBeTruthy();
  });

  it('Abrir WhatsApp abre la aplicación con el celular y el texto, anota que se abrió y lo dice', async () => {
    await openAccount();
    await press('Cobrar por WhatsApp');
    await pressReady('Abrir WhatsApp');

    await waitFor(() => expect(openURL).toHaveBeenCalledTimes(1));
    expect(openURL).toHaveBeenCalledWith(`whatsapp://send?phone=573004821937&text=${encodeURIComponent(MESSAGE)}`);
    await waitFor(() => expect(api.collectionOpened).toEqual(['c-Marta']));
    expect(await screen.findByText('Se abrió WhatsApp con el mensaje para Marta.')).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Cobrar por WhatsApp' })).toBeNull();
  });

  it('un doble toque rápido en Abrir WhatsApp lo abre y lo anota una sola vez', async () => {
    let release: () => void = () => undefined;
    openURL.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await openAccount();
    await press('Cobrar por WhatsApp');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abrir WhatsApp' })).toBeEnabled());
    const button = screen.getByRole('button', { name: 'Abrir WhatsApp' });

    await fireEvent.press(button);
    await fireEvent.press(button);
    await act(async () => release());

    expect(await screen.findByText('Se abrió WhatsApp con el mensaje para Marta.')).toBeTruthy();
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(api.collectionOpened).toEqual(['c-Marta']);
  });

  it('muestra las advertencias de la API sin bloquear y el botón dice Abrir de todos modos', async () => {
    api.collectionMessages.set('c-Marta', collection({ warnings: [SATURDAY, REPEATED] }));
    await openAccount();
    await press('Cobrar por WhatsApp');

    expect(await screen.findByText('Es sábado, 4:20 p. m.')).toBeTruthy();
    expect(screen.getByText(/La ley de cobranza permite cobrar L–V/)).toBeTruthy();
    expect(screen.getByText('Ya le escribiste hoy a Marta.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abrir WhatsApp' })).toBeNull();

    await pressReady('Abrir de todos modos');

    await waitFor(() => expect(openURL).toHaveBeenCalledTimes(1));
    expect(api.collectionOpened).toEqual(['c-Marta']);
  });

  it('si WhatsApp no está instalado, lo dice, deja copiar el mensaje y no anota que se abrió', async () => {
    openURL.mockRejectedValue(new Error('Could not open URL'));
    await openAccount();
    await press('Cobrar por WhatsApp');
    await pressReady('Abrir WhatsApp');

    expect(await screen.findByText('WhatsApp no está instalado en este teléfono.')).toBeTruthy();
    expect(screen.getByText(/Instálalo o copia el mensaje y envíalo por otro medio\./)).toBeTruthy();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abrir WhatsApp' })).toBeNull();
    expect(api.collectionOpened).toEqual([]);

    await press('Copiar mensaje');

    expect(copy).toHaveBeenCalledWith(MESSAGE);
    expect(await screen.findByText('Mensaje copiado')).toBeTruthy();
  });

  it('si no se pudo anotar que se abrió, avisa que el aviso de un segundo mensaje puede faltar', async () => {
    api.failCollectionOpened = true;
    await openAccount();
    await press('Cobrar por WhatsApp');
    await pressReady('Abrir WhatsApp');

    expect(
      await screen.findByText('Se abrió WhatsApp, pero no se pudo anotar que se escribió hoy. El aviso de un segundo mensaje puede faltar.'),
    ).toBeTruthy();
    expect(openURL).toHaveBeenCalledTimes(1);
  });

  it('el administrador ve el mensaje de su tienda tal como lo arma la API', async () => {
    api.role = 'ADMIN';
    const mine = 'Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $130.000; $80.000 están vencidos desde el 12 de diciembre.';
    api.customerAccounts.set('c-Marta', account({ store: centro, summary: { ...account().summary, balance: 130_000 } }));
    api.collectionMessages.set('c-Marta', collection({ message: mine, url: `https://wa.me/573004821937?text=${encodeURIComponent(mine)}` }));
    await openAccount();
    await press('Cobrar por WhatsApp');

    expect(await screen.findByText(mine)).toBeTruthy();
    await pressReady('Abrir WhatsApp');
    await waitFor(() => expect(openURL).toHaveBeenCalledWith(`whatsapp://send?phone=573004821937&text=${encodeURIComponent(mine)}`));
  });

  it('sin celular válido no hay botón y explica cómo arreglarlo', async () => {
    api.collectionMessages.set('c-Marta', collection({ unavailable: 'NO_PHONE', phone: null, phoneLabel: null, message: null, url: null }));
    await openAccount();

    expect(await screen.findByText(/Para cobrarle por WhatsApp, agrégale un celular de 10 dígitos en su ficha\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cobrar por WhatsApp' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Recibir abono' })).toBeTruthy();
  });

  it('sin saldo en lo que se ve no hay botón ni aviso', async () => {
    api.collectionMessages.set('c-Marta', collection({ unavailable: 'NO_BALANCE', phone: null, phoneLabel: null, message: null, url: null }));
    await openAccount();
    await screen.findByLabelText(/^Saldo por cobrar: /);

    await waitFor(() => expect(api.collectionReads).toEqual(['c-Marta']));
    expect(screen.queryByRole('button', { name: 'Cobrar por WhatsApp' })).toBeNull();
    expect(screen.queryByText(/Para cobrarle por WhatsApp/)).toBeNull();
  });

  it('en Sin cliente no hay botón ni se pide el mensaje', async () => {
    api.customerAccounts.set('without-customer', account({ customer: null }));
    await openAccount('sin-cliente');
    await screen.findByLabelText(/^Saldo por cobrar: /);

    expect(screen.queryByRole('button', { name: 'Cobrar por WhatsApp' })).toBeNull();
    expect(api.collectionReads).toEqual([]);
  });

  it('un cliente sin saldo no pide el mensaje', async () => {
    api.customerAccounts.set('c-Marta', account({ debts: [], summary: { ...account().summary, balance: 0, overdue: 0 } }));
    await openAccount();
    await screen.findByLabelText(/^Saldo por cobrar: /);

    expect(api.collectionReads).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Cobrar por WhatsApp' })).toBeNull();
  });

  it('si no se pudo preparar el mensaje lo dice con Reintentar y la cuenta sigue entera', async () => {
    api.failCollection = true;
    await openAccount();

    expect(await screen.findByText('No se pudo preparar el mensaje de cobro.')).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por cobrar: /)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cobrar por WhatsApp' })).toBeNull();

    api.failCollection = false;
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: 'Cobrar por WhatsApp' })).toBeTruthy();
  });

  it('cada vez que se abre vuelve a pedir el mensaje, para que el segundo del día salga advertido', async () => {
    await openAccount();
    await press('Cobrar por WhatsApp');
    await pressReady('Abrir WhatsApp');
    await waitFor(() => expect(api.collectionOpened).toEqual(['c-Marta']));

    api.collectionMessages.set('c-Marta', collection({ warnings: [REPEATED] }));
    await press('Cobrar por WhatsApp');

    expect(await screen.findByText('Ya le escribiste hoy a Marta.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir de todos modos' })).toBeTruthy();
  });
});

describe('Excel de Cuentas por cobrar', () => {
  it('el propietario comparte el Excel que arma el servidor con todas las tiendas', async () => {
    await openList();
    await press('Compartir Excel');

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith(expect.stringContaining('cuentas-por-cobrar-28-dic-2026.xlsx'), expect.objectContaining({ mimeType: XLSX }));
    expect(api.receivableExports).toHaveLength(1);
    expect(api.receivableExports[0]?.has('storeId')).toBe(false);
  });

  it('con una tienda escogida pide el Excel de esa tienda', async () => {
    await openList();
    await fireEvent.press(await screen.findByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Tienda Norte/ }));
    await screen.findByRole('button', { name: 'Tienda: Tienda Norte. Cambiar' });
    await press('Compartir Excel');

    await waitFor(() => expect(api.receivableExports).toHaveLength(1));
    expect(api.receivableExports[0]?.get('storeId')).toBe('s-Norte');
  });

  it('el administrador lo comparte sin mandar tienda: el servidor le da la suya', async () => {
    api.role = 'ADMIN';
    api.receivable = { store: centro, summary, customers: [customerRow()] };
    await openList();
    await press('Compartir Excel');

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(api.receivableExports).toHaveLength(1);
    expect(api.receivableExports[0]?.has('storeId')).toBe(false);
  });

  it('si el servidor falla, lo dice y no abre el menú del teléfono', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar: /);
    api.failReceivable = 500;
    await press('Compartir Excel');

    expect(await screen.findByText(/No se pudo generar el Excel/)).toBeTruthy();
    expect(share).not.toHaveBeenCalled();
  });

  it('sin nadie que deba no hay Excel que compartir', async () => {
    api.receivable = { store: null, summary: { ...summary, total: 0, overdue: 0, customers: 0, overdueCustomers: 0 }, customers: [] };
    await openList();

    expect(await screen.findByText('Ningún cliente te debe')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Compartir Excel' })).toBeNull();
  });
});
