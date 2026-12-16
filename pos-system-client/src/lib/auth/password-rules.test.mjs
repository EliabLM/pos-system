import test from 'node:test';
import assert from 'node:assert/strict';
import * as validation from '@pos/core/validation';

const { validateEmail, validatePassword } = validation;

const COMMON = 'La contraseña es muy común, aunque lleve números o símbolos. Elige una más difícil de adivinar';

test('rechaza una palabra muy usada con números o símbolos alrededor y dice por qué', () => {
  for (const password of [
    'Password123!', 'Qwerty2026*', '123Admin!', '**Administrador1**', 'Colombia2026!', 'P@ssw0rd1!',
    'Bienvenido1.', 'TeAmo12345.',
  ]) {
    assert.deepEqual(validatePassword(password), { valid: false, errors: [COMMON] }, password);
  }
});

test('la palabra se reconoce con tildes y ñ, escritas de cualquier forma', () => {
  for (const password of ['Contraseña2026!', 'Contrasena2026!', 'Corazón2026!', 'Corazón2026!'.normalize('NFD')]) {
    assert.deepEqual(validatePassword(password).errors, [COMMON], password);
  }
});

test('acepta una palabra común dentro de una contraseña más larga, y las secuencias', () => {
  for (const password of ['Mi#Password2026', 'Colombia-Azul-7', 'Panela1234#', 'Abcdefgh1#']) {
    assert.deepEqual(validatePassword(password), { valid: true, errors: [] }, password);
  }
});

test('dice qué falta cuando no cumple una regla', () => {
  const reasons = {
    '': 'La contraseña no puede estar vacía',
    'Corta#1': 'La contraseña debe tener al menos 8 caracteres',
    'panela#2026': 'La contraseña debe contener al menos una letra mayúscula',
    'PANELA#2026': 'La contraseña debe contener al menos una letra minúscula',
    'Panela#Azul': 'La contraseña debe contener al menos un número',
    Panela2026: 'La contraseña debe contener al menos un carácter especial',
    'Panela#1111': 'La contraseña no puede contener caracteres repetitivos',
    [`Panela#2026${'xy'.repeat(60)}`]: 'La contraseña no puede tener más de 128 caracteres',
  };
  for (const [password, reason] of Object.entries(reasons)) {
    assert.deepEqual(validatePassword(password), { valid: false, errors: [reason] }, password);
  }
});

test('los siete dominios de correo desechable siguen bloqueados', () => {
  for (const domain of [
    'tempmail.com', 'throwaway.email', 'guerrillamail.com', '10minutemail.com', 'mailinator.com', 'maildrop.cc',
    'temp-mail.org',
  ]) {
    assert.throws(() => validateEmail(`duena@${domain}`), /desechables/, domain);
  }
  assert.equal(validateEmail('duena@gmail.com'), true);
});
