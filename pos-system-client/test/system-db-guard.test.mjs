/**
 * #26: `systemDb` sees every organization. Only code that runs before or across
 * the tenant may import it; a new use must be added here with its reason.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = new URL('../src', import.meta.url).pathname;
const CORE_SRC = new URL('../../packages/core/src', import.meta.url).pathname;

const ALLOWED = {
  'actions/auth/getCurrentUser.ts': 'vista del usuario de la sesión, filtrada por su id',
  'actions/organization/organization.action.ts': 'onboarding: la organización aún no existe y el NIT es global',
  'lib/auth/invitation-view.ts': 'enlace público de invitación, por su id secreto',
  'core/adapters/auth/actor.ts': 'resuelve la organización del actor',
  'core/adapters/auth/auth.ts': 'login, sesiones e invitaciones corren antes de conocer la organización',
  'core/adapters/auth/assistant-connections.ts': 'asistentes conectados (#336): las conexiones propias, de todas las organizaciones de la persona',
  'core/adapters/auth/assistant.ts': 'conectar un asistente (#332): las organizaciones de la persona y el asistente antes de elegir organización',
  'core/adapters/prisma/users.ts': 'usuarios (#355): la identidad es global, se revisan sus otras membresías y sus ventas y movimientos',
  'core/scripts/sweep-orphan-images.ts': 'barrido de imágenes huérfanas (#384), que corre Ops: el bucket es de todas las organizaciones',
};

/** Where it is defined. */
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
