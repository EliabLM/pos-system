import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, paymentMethod } from '../../../test/stubs/fake-api';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-file-system', () => ({
  File: class extends Blob {
    constructor(uri: string) {
      super([uri], { type: 'image/jpeg' });
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { WEBP: 'webp' },
  ImageManipulator: {
    manipulate: () => ({
      resize: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///reducida.webp' }) }) }),
    }),
  },
}));

const library = jest.mocked(ImagePicker.launchImageLibraryAsync);
const picked = (uri: string) => ({ canceled: false as const, assets: [{ uri, width: 800, height: 600 }] });

let api: ReturnType<typeof fakeApi>;

const tap = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, value: string) => fireEvent.changeText(await screen.findByLabelText(label), value);

async function fillNewLoan() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/loans/new' });
  await type('¿Quién te prestó?', 'Don Efraín Rojas');
  await type('Capital', '1.000.000');
  await tap(/^Medio de pago:/);
  fireEvent.press(await screen.findByRole('radio', { name: 'Efectivo' }));
}

beforeEach(async () => {
  library.mockReset();
  clearNotice();
  api = fakeApi();
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Crédito', 'CREDIT')];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('fotos del pagaré al registrar un préstamo', () => {
  it('guarda el préstamo y le lleva la foto del pagaré antes de abrir el detalle', async () => {
    library.mockResolvedValue(picked('file:///pagare.jpg'));
    await fillNewLoan();

    expect(await screen.findByText('Pagaré o contrato')).toBeTruthy();
    await tap('Galería');
    expect(await screen.findByLabelText('Foto 1')).toBeTruthy();
    await tap('Registrar préstamo');

    expect(await screen.findByRole('header', { name: 'Don Efraín Rojas' })).toBeTruthy();
    expect(api.loanRequests).toHaveLength(1);
    expect(api.loanReceiptRequests).toHaveLength(1);
    expect(api.loanReceiptRequests[0]?.path).toBe('receipts');
  });

  it('sin foto no sube nada', async () => {
    await fillNewLoan();
    await tap('Registrar préstamo');

    expect(await screen.findByRole('header', { name: 'Don Efraín Rojas' })).toBeTruthy();
    expect(api.loanReceiptRequests).toHaveLength(0);
  });

  it('si la foto no sube, el préstamo ya quedó guardado y se reintenta solo la foto', async () => {
    library.mockResolvedValue(picked('file:///pagare.jpg'));
    api.failLoanReceiptLinks = 1;
    await fillNewLoan();
    await tap('Galería');
    await tap('Registrar préstamo');

    expect(await screen.findByText(/^El préstamo quedó guardado, pero 1 foto no subió\./)).toBeTruthy();
    expect(api.loanRequests).toHaveLength(1);
    await tap('Reintentar la foto');

    expect(await screen.findByRole('header', { name: 'Don Efraín Rojas' })).toBeTruthy();
    await waitFor(() => expect(api.loanReceiptRequests.filter((request) => request.method === 'POST')).toHaveLength(2));
    expect(api.loanRequests).toHaveLength(1);
  });

  it('con «Ahora no» abre el préstamo sin la foto', async () => {
    library.mockResolvedValue(picked('file:///pagare.jpg'));
    api.failLoanReceiptLinks = 1;
    await fillNewLoan();
    await tap('Galería');
    await tap('Registrar préstamo');
    await tap('Ahora no');

    expect(await screen.findByRole('header', { name: 'Don Efraín Rojas' })).toBeTruthy();
    expect(api.loanRequests).toHaveLength(1);
  });
});
