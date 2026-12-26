import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = new URL('../src', import.meta.url).pathname;
const CORE_SRC = new URL('../../packages/core/src', import.meta.url).pathname;

const ALLOWED = {
  'core/adapters/auth/actor.ts': 'resuelve la organización del actor',
  'core/adapters/auth/auth.ts': 'login, sesiones e invitaciones corren antes de conocer la organización',
  'core/adapters/auth/assistant-connections.ts': 'asistentes conectados (#336): las conexiones propias, de todas las organizaciones de la persona',
  'core/adapters/auth/notice-unsubscribe.ts': 'apagar el aviso desde el correo (#813): el enlace firmado se abre sin sesión y la persona y su negocio salen del propio enlace, así que se lee la membresía sin organización antes de entrar a la suya',
  'core/adapters/auth/email-stops.ts': 'correo que rebota (#816): el aviso de Resend llega sin sesión y frena una dirección, que es de la cuenta (users, de Better Auth) y no de una organización',
  'core/adapters/auth/email-confirmation.ts': 'confirmar el correo (#811): el enlace se abre sin sesión y la cuenta y su enlace (users, verifications) son de Better Auth, sin organización',
  'core/adapters/auth/assistant.ts': 'conectar un asistente (#332): las organizaciones de la persona y el asistente antes de elegir organización',
  'core/adapters/prisma/invitations.ts': 'enlace público de invitación (#676): se abre sin sesión, por su id secreto',
  'core/adapters/prisma/organizations.ts': 'alta de la organización (#357): aún no existe y el NIT es global',
  'core/adapters/prisma/users.ts': 'usuarios (#355): la identidad es global, se revisan sus otras membresías y sus ventas y movimientos',
  'core/scripts/sweep-orphan-images.ts': 'barrido de imágenes huérfanas (#384), que corre Ops: el bucket es de todas las organizaciones',
};

const DEFINITION = 'core/adapters/prisma/db.ts';

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' ? [] : walk(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

const sources = (root, prefix) =>
  walk(root).map((path) => [prefix + relative(root, path).split(sep).join('/'), readFileSync(path, 'utf8')]);

test('solo los archivos autorizados usan systemDb', () => {
  const users = [...sources(SRC, ''), ...sources(CORE_SRC, 'core/')]
    .filter(([rel, text]) => rel !== DEFINITION && /\bsystemDb\b/.test(text))
    .map(([rel]) => rel);
  assert.deepEqual(users.sort(), Object.keys(ALLOWED).sort());
});
