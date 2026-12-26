import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as Sharing from 'expo-sharing';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, loan, ME, PASSWORD } from '../../../test/stubs/fake-api';

const mockFiles = new Map<string, Uint8Array>();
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
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let api: ReturnType<typeof fakeApi>;

async function openLoans() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Préstamos, / }));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  share.mockClear();
  mockFiles.clear();
  await signOut();
  queryClient.clear();
});

describe('Excel de préstamos en la app', () => {
  it('comparte el Excel que arma el servidor con el menú del teléfono', async () => {
    api.loans = [loan('ln-1', { lender: 'Don Efraín Rojas' })];
    await openLoans();

    await fireEvent.press(await screen.findByRole('button', { name: 'Compartir Excel' }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith(
      expect.stringContaining('prestamos-26-dic-2026.xlsx'),
      expect.objectContaining({ mimeType: XLSX }),
    );
    expect(api.loansExports).toBe(1);
    expect([...mockFiles.values()][0]).toEqual(new Uint8Array([80, 75, 3, 4]));
  });

  it('si el Excel falla, lo dice, no comparte nada y se puede intentar otra vez', async () => {
    api.loans = [loan('ln-1', { lender: 'Don Efraín Rojas' })];
    api.failExports = true;
    await openLoans();

    await fireEvent.press(await screen.findByRole('button', { name: 'Compartir Excel' }));

    expect(await screen.findByText(/No se pudo generar el Excel/)).toBeTruthy();
    expect(share).not.toHaveBeenCalled();

    api.failExports = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Compartir Excel' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(api.loansExports).toBe(2);
  });

  it('sin préstamos no ofrece el Excel', async () => {
    await openLoans();

    await screen.findByText('Todavía no tienes préstamos');
    expect(screen.queryByRole('button', { name: 'Compartir Excel' })).toBeNull();
    expect(api.loansExports).toBe(0);
  });
});
