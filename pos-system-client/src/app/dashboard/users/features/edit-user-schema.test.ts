import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editUserSchema } from './edit-user-schema';

const base = { name: 'Vendedor Uno', email: 'vendedor@pos.test', storeId: null, active: true };

const firstError = async (password: string, confirmPassword: string) => {
  try {
    await editUserSchema.validate({ ...base, password, confirmPassword });
    return null;
  } catch (error) {
    return (error as { errors: string[] }).errors[0];
  }
};

test('dejar la contraseña vacía es válido: no se cambia', async () => {
  assert.equal(await firstError('', ''), null);
});

test('la contraseña nueva sigue las mismas reglas que el registro', async () => {
  for (const weak of ['Corta#1', 'sinmayuscula#2026', 'SinEspecial2026', 'Password123!', `Aa1#${'x'.repeat(130)}`]) {
    assert.ok(await firstError(weak, weak), weak);
  }
  assert.equal(await firstError('Nueva#Clave2026', 'Nueva#Clave2026'), null);
});

test('la confirmación debe coincidir', async () => {
  assert.equal(await firstError('Nueva#Clave2026', 'Nueva#Clave2027'), 'Las contraseñas no coinciden');
  assert.equal(await firstError('Nueva#Clave2026', ''), 'Las contraseñas no coinciden');
  assert.equal(await firstError('', 'Nueva#Clave2026'), 'Las contraseñas no coinciden');
});
