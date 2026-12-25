import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_RECEIPTS,
  canAddReceipt,
  failedUploadText,
  receiptCountLabel,
  receiptFileProblem,
  receiptSrc,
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
