import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validatePassword } from '@pos/core/validation';
import { loginSchema } from './login/login-schema';
import { registerSchema } from './register/register-schema';

async function firstError(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return (error as { errors: string[] }).errors[0];
  }
}

const register = (password: string) => firstError(() => registerSchema.validateAt('password', { password }));

test('el registro acepta y rechaza lo mismo que el servidor, con el mismo mensaje', async () => {
  for (const password of [
    'Password123!', 'Corta#1', 'panela#2026', 'Panela2026', 'Panela#1111', `Panela#2026${'xy'.repeat(60)}`,
    'Panela#2026', 'Panela-2026', 'Panela_(2026)',
  ]) {
    assert.equal(await register(password), validatePassword(password).errors[0] ?? null, password);
  }
  assert.equal(await register(''), 'La contraseña es requerida');
});

test('el inicio de sesión no exige ninguna regla a la contraseña, solo que esté escrita', async () => {
  for (const password of ['Password123!', 'abc', '123456']) {
    assert.equal(await firstError(() => loginSchema.validate({ email: 'duena@pos.test', password })), null, password);
  }
  assert.equal(
    await firstError(() => loginSchema.validate({ email: 'duena@pos.test', password: '' })),
    'La contraseña es obligatoria',
  );
});
