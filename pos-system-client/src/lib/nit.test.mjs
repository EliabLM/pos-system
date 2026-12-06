import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../test/load-with-mocks.mjs';

const { normalizeNit } = await loadWithMocks('src/lib/nit.ts', {});

test('normalizeNit: quita puntos y espacios y deja el guion del dígito de verificación', () => {
  assert.equal(normalizeNit('900.123.456-7'), '900123456-7');
  assert.equal(normalizeNit('900123456-7'), '900123456-7');
  assert.equal(normalizeNit(' 900 123 456 - 7 '), '900123456-7');
  assert.equal(normalizeNit('900.123.456–7'), '900123456-7');
});

test('normalizeNit: sin guion no inventa el dígito de verificación', () => {
  assert.equal(normalizeNit('900.123.456'), '900123456');
});

test('normalizeNit: vacío, espacios o solo separadores → null', () => {
  assert.equal(normalizeNit(''), null);
  assert.equal(normalizeNit('   '), null);
  assert.equal(normalizeNit(' . . '), null);
  assert.equal(normalizeNit(null), null);
  assert.equal(normalizeNit(undefined), null);
});
