import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as yup from 'yup';
import { productReferenceFields, referenceOrNull } from './product-references';

const schema = yup.object().shape(productReferenceFields);

test('un producto sin categoría, marca ni unidad pasa la validación del formulario', async () => {
  const values = await schema.validate({ categoryId: '', brandId: '', unitMeasureId: '' });
  assert.deepEqual(values, { categoryId: '', brandId: '', unitMeasureId: '' });
});

test('una referencia vacía viaja como null y una elegida se conserva', () => {
  assert.equal(referenceOrNull(''), null);
  assert.equal(referenceOrNull(undefined), null);
  assert.equal(referenceOrNull(null), null);
  assert.equal(referenceOrNull('3f2a'), '3f2a');
});
