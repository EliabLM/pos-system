import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { build } from 'esbuild';

const PRISMA_MOCK = `
const model = { count: async () => 0 };
export const createPrismaClient = () => ({
  user: model, organization: model, sale: model, product: model, $disconnect: async () => {},
});
`;

const { outputFiles } = await build({
  entryPoints: ['scripts/backup-database.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
  plugins: [
    {
      name: 'mock-prisma',
      setup(plugin) {
        plugin.onResolve({ filter: /^@pos\/core\/prisma-client$/ }, (args) => ({ path: args.path, namespace: 'mock' }));
        plugin.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: PRISMA_MOCK, loader: 'js' }));
      },
    },
  ],
});

const DUMP_END = '-- PostgreSQL database dump complete';
const PASSWORD = 'clave-de-prueba';

function runBackup(t, pgDump, args = []) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = join(dir, 'backup.mjs');
  writeFileSync(script, outputFiles[0].text);
  writeFileSync(join(dir, 'pg_dump'), `#!/bin/sh\n${pgDump}\n`);
  chmodSync(join(dir, 'pg_dump'), 0o755);
  const outputDir = join(dir, 'backups');

  const result = spawnSync(process.execPath, [script, `--output-dir=${outputDir}`, '--suffix=prueba', ...args], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      DIRECT_URL: `postgresql://respaldo:${PASSWORD}@localhost:1/pos`,
    },
  });

  return { status: result.status, output: result.stdout + result.stderr, files: () => readdirSync(outputDir).sort() };
}

const FAILING_DUMP = 'echo "-- volcado a medias"\necho "pg_dump: error: se perdió la conexión" >&2\nexit 1';

for (const [name, args] of [['comprimido', ['--compress']], ['sin comprimir', []]]) {
  test(`respaldo ${name}: si pg_dump falla termina con error y no deja archivos`, (t) => {
    const run = runBackup(t, FAILING_DUMP, args);

    assert.equal(run.status, 1);
    assert.deepEqual(run.files(), []);
    assert.match(run.output, /se perdió la conexión/);
    assert.doesNotMatch(run.output, /Backup completado/);
    assert.ok(!run.output.includes(PASSWORD));
  });
}

test('respaldo comprimido: la indicación para verificarlo funciona', (t) => {
  const run = runBackup(t, `echo "${DUMP_END}"`, ['--compress']);

  assert.equal(run.status, 0, run.output);
  assert.deepEqual(run.files(), ['pos-system-backup-prueba.json', 'pos-system-backup-prueba.sql.gz']);
  assert.ok(!run.output.includes(PASSWORD));

  const [, command] = run.output.match(/Verificar el backup: (.*?)(?:\x1b|\n)/);
  const verification = spawnSync('sh', ['-c', command], { encoding: 'utf8' });
  assert.equal(verification.status, 0, verification.stderr);
  assert.match(verification.stdout, new RegExp(DUMP_END));
});
