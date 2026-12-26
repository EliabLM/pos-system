import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { ROOT, nodeBin, ports, postgresBin, stateDir, stateFile } from './config.mjs';
import { terminateTree } from './proc.mjs';

export const VERIFICAR_WEBHOOK_SECRET = `whsec_${Buffer.from('verificar-sin-envio-816').toString('base64')}`;

const PASSTHROUGH = ['HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM', 'SHELL', 'PNPM_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME'];
const DATABASE = 'pos_test';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const secret = () => randomBytes(24).toString('hex');

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function waitFor(label, probe, { timeoutMs, alive }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!alive()) throw new Error(`${label}: el proceso terminó antes de responder`);
    if (await probe().catch(() => false)) return;
    await sleep(1000);
  }
  throw new Error(`${label}: no respondió a tiempo`);
}

export async function ejecutar() {
  const env = process.env;
  const { web, api } = ports(env);
  const node = nodeBin(env);
  const pgBin = postgresBin(env);
  const datos = join(stateDir(env), `pg-${process.pid}`);
  const file = stateFile(web, env);

  const baseEnv = { PATH: `${dirname(node)}:${env.PATH ?? ''}`, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of PASSTHROUGH) if (env[key] !== undefined) baseEnv[key] = env[key];

  let lectura = null;
  const publish = (estado, mensaje) => {
    const body = JSON.stringify({ pid: process.pid, worktree: ROOT, web, api, datos, lectura, estado, mensaje });
    writeFileSync(`${file}.tmp`, body, { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };

  const running = [];
  let closing = false;

  const run = (label, command, args, extraEnv = {}, cwd = ROOT) =>
    new Promise((resolve, reject) => {
      process.stdout.write(`\n== ${label}\n`);
      const child = spawn(command, args, { cwd, env: { ...baseEnv, ...extraEnv }, stdio: ['ignore', 'inherit', 'inherit'] });
      running.push(child);
      child.once('error', reject);
      child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${label} terminó con código ${code}`))));
    });

  const serve = (label, command, args, extraEnv, cwd) => {
    process.stdout.write(`\n== ${label}\n`);
    const child = spawn(command, args, { cwd, env: { ...baseEnv, ...extraEnv }, stdio: ['ignore', 'inherit', 'inherit'] });
    running.push(child);
    child.once('exit', (code) => {
      if (closing) return;
      publish('error', `${label} terminó con código ${code}`);
      shutdown(1);
    });
    return child;
  };

  const shutdown = async (code) => {
    if (closing) return;
    closing = true;
    for (const child of [...running].reverse()) {
      if (child.pid && child.exitCode === null) await terminateTree(child.pid, { graceMs: 15_000 });
    }
    rmSync(datos, { recursive: true, force: true });
    if (code === 0) rmSync(file, { force: true });
    process.exit(code);
  };
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));

  try {
    mkdirSync(stateDir(env), { recursive: true });
    publish('preparando', 'Revisando dependencias');
    if (!existsSync(join(ROOT, 'node_modules')) || !existsSync(join(ROOT, 'packages', 'core', 'dist'))) {
      publish('preparando', 'Instalando dependencias (pnpm install)');
      await run('pnpm install', 'pnpm', ['install', '--frozen-lockfile']);
    }
    publish('preparando', 'Compilando los tipos y el cliente de la API');
    await run('paquetes de la API', 'pnpm', ['--filter', '@pos/dto-types', '--filter', '@pos/api-client', 'build']);

    publish('preparando', 'Creando la base de datos de prueba');
    const pgPort = await freePort();
    const superPassword = secret();
    const appPassword = secret();
    const migratorPassword = secret();
    mkdirSync(datos, { recursive: true, mode: 0o700 });
    const pwfile = join(datos, '.pwfile');
    writeFileSync(pwfile, superPassword, { mode: 0o600 });
    await run('initdb', join(pgBin, 'initdb'), ['-D', join(datos, 'data'), '-U', 'postgres', '-A', 'scram-sha-256', `--pwfile=${pwfile}`, '-E', 'UTF8']);
    rmSync(pwfile, { force: true });

    const postgres = serve(
      'postgres',
      join(pgBin, 'postgres'),
      ['-D', join(datos, 'data'), '-p', String(pgPort), '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'fsync=off', '-c', 'max_connections=60', '-c', 'shared_buffers=64MB'],
      {},
      ROOT,
    );
    const connection = (user, password, database = DATABASE) => `postgresql://${user}:${password}@127.0.0.1:${pgPort}/${database}`;
    const pgEnv = { PGPASSWORD: superPassword };
    await waitFor(
      'postgres',
      async () => {
        const probe = spawn(join(pgBin, 'pg_isready'), ['-h', '127.0.0.1', '-p', String(pgPort)], { stdio: 'ignore' });
        return new Promise((resolve) => probe.once('exit', (code) => resolve(code === 0)));
      },
      { timeoutMs: 60_000, alive: () => postgres.exitCode === null },
    );
    await run('createdb', join(pgBin, 'createdb'), ['-h', '127.0.0.1', '-p', String(pgPort), '-U', 'postgres', DATABASE], pgEnv);

    publish('preparando', 'Aplicando migraciones');
    const rolesEnv = { ...pgEnv, POS_APP_PASSWORD: appPassword, POS_MIGRATOR_PASSWORD: migratorPassword };
    const roles = () =>
      run('roles', join(pgBin, 'psql'), [connection('postgres', superPassword), '-X', '-q', '-f', join(ROOT, 'pos-system-server', 'scripts', 'db', 'rls-roles.sql')], rolesEnv);
    await roles();
    const migrator = connection('pos_migrator', migratorPassword);
    await run('migraciones', 'pnpm', ['--filter', '@pos/server', 'db:deploy'], { DATABASE_URL: migrator, DIRECT_URL: migrator });
    await roles();

    publish('preparando', 'Creando el rol de solo lectura para las consultas');
    const lecturaPassword = secret();
    await run('lectura', join(pgBin, 'psql'), [connection('postgres', superPassword), '-X', '-q', '-f', join(ROOT, 'scripts', 'verificar', 'lectura.sql')], {
      ...pgEnv,
      POS_LECTURA_PASSWORD: lecturaPassword,
    });
    lectura = { puerto: pgPort, usuario: 'pos_lectura', clave: lecturaPassword, base: DATABASE };

    publish('preparando', 'Sembrando el negocio de pruebas');
    await run('semilla', 'pnpm', ['-C', 'pos-system-client', 'db:seed'], {
      DATABASE_URL: migrator,
      DIRECT_URL: migrator,
      NODE_ENV: 'test',
      POS_SEED_ALLOW_RESET: '1',
    });

    const appUrl = connection('pos_app', appPassword);
    const authSecret = secret();
    const common = { DATABASE_URL: appUrl, DIRECT_URL: appUrl, BETTER_AUTH_SECRET: authSecret, HTTPS_ENABLED: 'false', UPLOADS_DIR: join(datos, 'uploads') };

    publish('preparando', `Levantando la API en el puerto ${api}`);
    const server = serve(
      'server',
      join(ROOT, 'pos-system-server', 'node_modules', '.bin', 'tsx'),
      [join(ROOT, 'pos-system-server', 'src', 'server.ts')],
      { ...common, NODE_ENV: 'development', PORT: String(api), LOG_LEVEL: 'warn', BETTER_AUTH_URL: `http://127.0.0.1:${api}`, WEB_URL: `http://127.0.0.1:${web}`, AUTH_SIGN_IN_MAX_ATTEMPTS: '1000', RESEND_API_KEY: 'verificar-sin-envio', RESEND_API_URL: 'http://127.0.0.1:9/emails', RESEND_WEBHOOK_SECRET: VERIFICAR_WEBHOOK_SECRET },
      join(ROOT, 'pos-system-server'),
    );
    await waitFor('server', async () => (await fetch(`http://127.0.0.1:${api}/api/v1/health`)).ok, {
      timeoutMs: 120_000,
      alive: () => server.exitCode === null,
    });

    publish('preparando', `Levantando la web en el puerto ${web} (la primera pantalla compila)`);
    const client = serve(
      'client',
      node,
      [join(ROOT, 'pos-system-client', 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '--turbopack', '-H', '127.0.0.1', '-p', String(web)],
      { NODE_ENV: 'development', HTTPS_ENABLED: 'false', API_INTERNAL_URL: `http://127.0.0.1:${api}` },
      join(ROOT, 'pos-system-client'),
    );
    await waitFor('client', async () => (await fetch(`http://127.0.0.1:${web}/auth/login`)).ok, {
      timeoutMs: 600_000,
      alive: () => client.exitCode === null,
    });

    publish('listo', 'La app responde');
  } catch (error) {
    publish('error', error.message);
    process.stderr.write(`${error.stack ?? error.message}\n`);
    await shutdown(1);
  }
  setInterval(() => {}, 1 << 30);
}
