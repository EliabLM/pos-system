// #290: when the APK of the app is built, and what may write to the repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appDependencies, needsApk } from './app-apk-changes.mjs';

const lock = ({ appExpo = '58.1.1', nested = '1.0.0', web = '15.0.0', webLink = 'next' } = {}) => `lockfileVersion: '9.0'

importers:

  pos-system-app:
    dependencies:
      '@pos/api-client':
        specifier: workspace:*
        version: link:../packages/api-client
      expo:
        specifier: ~58.1.1
        version: ${appExpo}(next@${web})(react@19.3.0)

  pos-system-client:
    dependencies:
      ${webLink}:
        specifier: ^15.0.0
        version: ${web}

  packages/api-client:
    dependencies:
      '@pos/dto-types':
        specifier: workspace:*
        version: link:../dto-types

  packages/dto-types: {}

packages:

  expo@${appExpo}:
    resolution: {integrity: sha512-expo}
    peerDependencies:
      next: '*'
      react: '*'
    peerDependenciesMeta:
      next:
        optional: true

  nested@${nested}:
    resolution: {integrity: sha512-nested-${nested}}

  next@${web}:
    resolution: {integrity: sha512-next-${web}}

  react@19.3.0:
    resolution: {integrity: sha512-react}

snapshots:

  expo@${appExpo}(next@${web})(react@19.3.0):
    dependencies:
      aliased: nested@${nested}
      react: 19.3.0
    optionalDependencies:
      next: ${web}

  nested@${nested}: {}

  next@${web}: {}

  react@19.3.0: {}
`;

const changed = (files, before = lock(), after = lock()) => needsApk({ files, before, after });

test('compila con cambios en la app o en los paquetes del monorepo que usa', () => {
  for (const file of [
    'pos-system-app/src/app/login.tsx',
    'pos-system-app/app.json',
    'packages/api-client/src/index.ts',
    'packages/dto-types/openapi.json',
    '.nvmrc',
    '.github/workflows/app-apk.yml',
  ]) {
    assert.equal(changed([file]), true, file);
  }
});

test('no compila con cambios fuera de la app ni con su documentación', () => {
  assert.equal(
    changed([
      'pos-system-client/src/app/page.tsx',
      'pos-system-server/src/server.ts',
      'packages/core/src/index.ts',
      'pos-system-app/README.md',
      'docs/STATUS.md',
    ]),
    false,
  );
});

test('el lockfile solo cuenta si cambian las dependencias de la app', () => {
  const files = ['pnpm-lock.yaml'];
  assert.equal(changed(files, lock(), lock({ web: '15.1.0' })), false, 'dependencia de la web');
  assert.equal(changed(files, lock(), lock({ appExpo: '58.1.2' })), true, 'dependencia directa');
  assert.equal(changed(files, lock(), lock({ nested: '1.0.1' })), true, 'dependencia indirecta con alias');
});

test('las dependencias reales de la app incluyen sus paquetes y no la web ni el server', () => {
  const { dirs, fingerprint } = appDependencies(readFileSync(new URL('../../pnpm-lock.yaml', import.meta.url), 'utf8'));
  assert.deepEqual([...dirs].sort(), ['packages/api-client', 'packages/dto-types', 'pos-system-app']);
  const lines = fingerprint.split('\n');
  const has = (name) => lines.some((line) => line.startsWith(`${name}@`));
  for (const name of ['expo', 'react-native', 'hermes-compiler', 'openapi-fetch']) assert.ok(has(name), name);
  // Optional peers of better-auth that the web and the server bring.
  for (const name of ['next', 'prisma', '@prisma/client', 'pg']) assert.ok(!has(name), name);
});

const workflow = readFileSync(new URL('../../.github/workflows/app-apk.yml', import.meta.url), 'utf8');

test('solo el trabajo que publica puede escribir, y no ejecuta código del repo', () => {
  assert.match(workflow, /^permissions:\n {2}contents: read$/m);
  assert.equal(workflow.match(/: write$/gm)?.length, 1);
  const publish = workflow.split('\n  publish:\n')[1];
  assert.match(publish, /^ {4}permissions:\n {6}contents: write$/m);
  assert.match(publish, /^ {4}if: .*github\.ref == 'refs\/heads\/main'.*github\.event_name != 'pull_request'/m);
  assert.doesNotMatch(publish, /actions\/checkout|pnpm|gradlew/);
  assert.doesNotMatch(workflow, /secrets\./);
});

test('el APK se compila para la API de producción', () => {
  assert.match(workflow, /^ {6}EXPO_PUBLIC_API_URL: https:\/\/api\.posagil\.com$/m);
  assert.match(workflow, /gradlew .*assembleRelease/);
});
