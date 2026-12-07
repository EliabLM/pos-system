import test from 'node:test';
import assert from 'node:assert/strict';
import { footwearFields } from './footwear-fields';
import * as yup from 'yup';

const schema = yup.object(footwearFields);

test('talla, color y modelo opcionales: sin valores validan y quedan en null', async () => {
  const out = await schema.validate({});
  assert.deepEqual(out, { size: null, color: null, model: null });
});

test('cadenas vacías o null se guardan como null', async () => {
  const out = await schema.validate({ size: '', color: null, model: '' });
  assert.deepEqual(out, { size: null, color: null, model: null });
});

test('valores informados se conservan', async () => {
  const out = await schema.validate({ size: '42', color: 'Negro', model: 'Air' });
  assert.deepEqual(out, { size: '42', color: 'Negro', model: 'Air' });
});
