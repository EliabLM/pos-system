/**
 * #26: `systemDb` sees every organization. Only code that runs before or across
 * the tenant may import it; a new use must be added here with its reason.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = new URL('../src', import.meta.url).pathname;

const ALLOWED = {
  'actions/auth/getCurrentUser.ts': 'vista del usuario de la sesión, filtrada por su id',
  'actions/organization/organization.action.ts': 'onboarding: la organización aún no existe y el NIT es global',
  'actions/user/user.actions.ts': 'la identidad del usuario es global: otras membresías, ventas y vendedores',
  'lib/auth/actor.ts': 'resuelve la organización del actor',
  'lib/auth/better-auth.ts': 'login, sesiones e invitaciones corren antes de conocer la organización',
  'lib/auth/invitation-view.ts': 'enlace público de invitación, por su id secreto',
};

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' ? [] : walk(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

test('solo los archivos autorizados usan systemDb', () => {
  const users = walk(SRC)
    .map((path) => [relative(SRC, path).split(sep).join('/'), readFileSync(path, 'utf8')])
    .filter(([rel, text]) => rel !== 'lib/db.ts' && /\bsystemDb\b/.test(text))
    .map(([rel]) => rel);
  assert.deepEqual(users.sort(), Object.keys(ALLOWED).sort());
});
