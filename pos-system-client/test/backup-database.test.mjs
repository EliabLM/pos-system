import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { build } from 'esbuild';

const PRISMA_MOCK = `
const model = { count: async () => 0 };
export const createPrismaClient = (url = process.env.DATABASE_URL) => {
  if (!url) throw new Error('las estadísticas no recibieron la URL');
  return { user: model, organization: model, sale: model, product: model, $disconnect: async () => {} };
};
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

const DATABASE_URL = `postgresql://respaldo:${PASSWORD}@localhost:1/pos`;

function runBackup(t, pgDump, args = [], url = DATABASE_URL) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = join(dir, 'backup.mjs');
  writeFileSync(script, outputFiles[0].text);
  writeFileSync(join(dir, 'pg_dump'), `#!/bin/sh\n${pgDump}\n`);
  chmodSync(join(dir, 'pg_dump'), 0o755);
  const outputDir = join(dir, 'backups');

  writeFileSync(join(dir, '.env'), `DIRECT_URL=${DATABASE_URL}\n`);

  const result = spawnSync(process.execPath, [script, `--output-dir=${outputDir}`, '--suffix=prueba', ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      DIRECT_URL: url,
    },
  });

  const verify = () => {
    const [, command] = result.stdout.match(/Verificar el backup: (.*?)(?:\x1b|\n)/);
    const psqlCalled = join(dir, 'psql-invocado');
    writeFileSync(join(dir, 'psql'), `#!/bin/sh\ntouch "${psqlCalled}"\n`);
    chmodSync(join(dir, 'psql'), 0o755);
    const verification = spawnSync('sh', ['-c', command], { encoding: 'utf8', env: { PATH: `${dir}${delimiter}${process.env.PATH}` } });
    return { ...verification, wroteToDatabase: existsSync(psqlCalled) };
  };

  const read = (file) => readFileSync(join(dir, file), 'utf8');

  return { status: result.status, output: result.stdout + result.stderr, files: () => readdirSync(outputDir).sort(), read, verify };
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

for (const [name, args, extension] of [['comprimido', ['--compress'], 'sql.gz'], ['sin comprimir', [], 'sql']]) {
  test(`respaldo ${name}: la indicación para verificarlo encuentra el final sin tocar la base`, (t) => {
    const run = runBackup(t, `echo "${DUMP_END}"`, args);

    assert.equal(run.status, 0, run.output);
    assert.deepEqual(run.files(), ['pos-system-backup-prueba.json', `pos-system-backup-prueba.${extension}`]);
    assert.ok(!run.output.includes(PASSWORD));

    const verification = run.verify();
    assert.equal(verification.wroteToDatabase, false);
    assert.equal(verification.status, 0, verification.stderr);
    assert.match(verification.stdout, new RegExp(DUMP_END));
  });
}

test('respaldo: el usuario y la contraseña codificados en la URL llegan decodificados a pg_dump', (t) => {
  const run = runBackup(
    t,
    `dir="$(dirname "$0")"\nprintf '%s\\n' "$@" > "$dir/argumentos"\nprintf '%s' "$PGPASSWORD" > "$dir/clave"\necho "${DUMP_END}"`,
    [],
    'postgresql://respaldo%40negocio:cl%40ve%3A%2F%23%25@localhost:1/pos',
  );

  assert.equal(run.status, 0, run.output);
  assert.equal(run.read('clave'), 'cl@ve:/#%');
  const pgDumpArgs = run.read('argumentos').split('\n');
  assert.equal(pgDumpArgs[pgDumpArgs.indexOf('-U') + 1], 'respaldo@negocio');
  assert.ok(!pgDumpArgs.join(' ').includes('cl@ve'));
  assert.ok(!run.output.includes('cl@ve'));
  assert.ok(!run.output.includes('cl%40ve'));
});

test('respaldo sin URL: no lee .env y dice cómo pasarla', (t) => {
  const run = runBackup(t, `echo "${DUMP_END}"`, [], '');

  assert.equal(run.status, 1);
  assert.match(run.output, /variable de entorno/);
  assert.match(run.output, /--env-file=/);
  assert.ok(!run.output.includes(PASSWORD));
});
