import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_RECEIPTS,
  canAddReceipt,
  failedUploadText,
  receiptCountLabel,
  receiptFileProblem,
  guardOpenChange,
  receiptSrc,
  sendReceiptPhoto,
  uploadingOf,
  withUploading,
  withoutUploading,
} from './payment-receipts';

const MB = 1024 * 1024;

test('acepta fotos JPG, PNG o WEBP de hasta 5 MB y explica por qué rechaza las demás', () => {
  assert.equal(receiptFileProblem({ name: 'recibo.jpg', type: 'image/jpeg', size: 5 * MB }), null);
  assert.equal(receiptFileProblem({ name: 'recibo.png', type: 'image/png', size: 1 }), null);
  assert.equal(receiptFileProblem({ name: 'recibo.webp', type: 'image/webp', size: 1 }), null);
  assert.equal(
    receiptFileProblem({ name: 'extracto-diciembre.pdf', type: 'application/pdf', size: 1 }),
    '«extracto-diciembre.pdf» no es una imagen. Sube una foto JPG, PNG o WEBP de máximo 5 MB.',
  );
  assert.equal(
    receiptFileProblem({ name: 'recibo.heic', type: 'image/heic', size: 1 }),
    '«recibo.heic» no es una imagen. Sube una foto JPG, PNG o WEBP de máximo 5 MB.',
  );
  assert.equal(
    receiptFileProblem({ name: 'foto.jpg', type: 'image/jpeg', size: 5 * MB + 1 }),
    '«foto.jpg» pesa más de 5 MB. Sube una foto JPG, PNG o WEBP de máximo 5 MB.',
  );
});

test('un pago lleva hasta 3 fotos y el recuadro dice cuántas lleva', () => {
  assert.equal(MAX_RECEIPTS, 3);
  assert.equal(canAddReceipt(0), true);
  assert.equal(canAddReceipt(2), true);
  assert.equal(canAddReceipt(3), false);
  assert.equal(receiptCountLabel(0), '0 de 3');
  assert.equal(receiptCountLabel(2), '2 de 3');
});

test('si alguna foto no sube, el aviso dice cuántas y que el pago ya quedó', () => {
  assert.equal(failedUploadText(1), 'El pago quedó guardado, pero 1 foto no subió.');
  assert.equal(failedUploadText(2), 'El pago quedó guardado, pero 2 fotos no subieron.');
});

test('la foto se pide por la ruta de la API en el mismo sitio, con la sesión', () => {
  assert.equal(
    receiptSrc('https://api.posagil.com/api/v1/payment-receipts/0190a1b2-0000-7000-8000-000000000001'),
    '/api/v1/payment-receipts/0190a1b2-0000-7000-8000-000000000001',
  );
  assert.equal(receiptSrc('/api/v1/payment-receipts/abc'), '/api/v1/payment-receipts/abc');
});

test('reintentar una foto reusa la clave ya subida y solo vuelve a enlazarla', async () => {
  const uploads: string[] = [];
  const links: string[] = [];
  let linkFails = true;
  const steps = {
    upload: async (file: { name: string }) => {
      uploads.push(file.name);
      return `clave-${uploads.length}`;
    },
    link: async (key: string) => {
      links.push(key);
      if (linkFails) {
        linkFails = false;
        throw new Error('Se perdió la respuesta');
      }
      return ['soporte-1'];
    },
  };
  const photo: { file: { name: string }; key: string | null } = { file: { name: 'recibo.jpg' }, key: null };
  const remember = (key: string) => {
    photo.key = key;
  };

  await assert.rejects(sendReceiptPhoto(photo, steps, remember), /Se perdió la respuesta/);
  assert.equal(photo.key, 'clave-1');

  assert.deepEqual(await sendReceiptPhoto(photo, steps, remember), ['soporte-1']);
  assert.deepEqual(uploads, ['recibo.jpg']);
  assert.deepEqual(links, ['clave-1', 'clave-1']);
});

test('si la subida falla, el reintento vuelve a subir la foto porque no hay clave', async () => {
  let attempts = 0;
  const steps = {
    upload: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Sin conexión');
      return 'clave-2';
    },
    link: async (key: string) => [key],
  };
  const photo: { file: string; key: string | null } = { file: 'recibo.png', key: null };
  const remember = (key: string) => {
    photo.key = key;
  };

  await assert.rejects(sendReceiptPhoto(photo, steps, remember), /Sin conexión/);
  assert.equal(photo.key, null);
  assert.deepEqual(await sendReceiptPhoto(photo, steps, remember), ['clave-2']);
  assert.equal(attempts, 2);
});

test('mientras guarda o sube, el diálogo no se cierra con Escape ni con un clic fuera', () => {
  const calls: boolean[] = [];
  const onOpenChange = (open: boolean) => {
    calls.push(open);
  };

  guardOpenChange(true, onOpenChange)(false);
  assert.deepEqual(calls, []);

  guardOpenChange(false, onOpenChange)(false);
  assert.deepEqual(calls, [false]);
});

test('las fotos que suben son de su pago: otro pago no las ve ni queda bloqueado', () => {
  const tile = { id: 't1', src: 'blob:recibo', state: 'uploading' as const };
  const state = withUploading({}, 'pago-a', tile);

  assert.deepEqual(uploadingOf(state, 'pago-a'), [tile]);
  assert.deepEqual(uploadingOf(state, 'pago-b'), []);
  assert.deepEqual(uploadingOf(withoutUploading(state, 'pago-a', 't1'), 'pago-a'), []);
});
