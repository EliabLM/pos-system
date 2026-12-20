import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = join(dirname(fileURLToPath(import.meta.url)), 'index.mjs');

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

function pairOfPorts() {
  return freePort().then(async (web) => {
    const api = await freePort();
    return { web, api };
  });
}

function verificar(args, env) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 20 * 60 * 1000,
  });
}

function alive(pid) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const stat = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
  return stat !== '' && !stat.startsWith('Z');
}

function descendantsOf(pid) {
  const out = spawnSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).stdout;
  const children = new Map();
  for (const line of out.trim().split('\n')) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    children.set(parent, [...(children.get(parent) ?? []), child]);
  }
  const found = [];
  const queue = [pid];
  while (queue.length) {
    for (const child of children.get(queue.shift()) ?? []) {
      found.push(child);
      queue.push(child);
    }
  }
  return found;
}

async function waitFor(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

test('con el puerto ocupado dice quién lo tiene y no lo mata', async () => {
  const { web, api } = await pairOfPorts();
  const stateDir = mkdtempSync(join(tmpdir(), 'verificar-test-'));
  const holder = spawn(
    process.execPath,
    ['-e', `require('node:net').createServer().listen(${web}, '127.0.0.1')`],
    { stdio: 'ignore' },
  );
  try {
    assert.ok(await waitFor(() => !holder.killed && holder.pid && spawnSync('ss', ['-ltn', `sport = :${web}`], { encoding: 'utf8' }).stdout.includes(`:${web}`), 10_000));
    const result = verificar([], { POS_VERIFICAR_PUERTO: String(web), POS_VERIFICAR_PUERTO_API: String(api), POS_VERIFICAR_ESTADO: stateDir });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(`${web}`));
    assert.match(result.stderr, new RegExp(`PID ${holder.pid}\\b`));
    assert.match(result.stderr, /worktree|directorio/i);
    assert.ok(alive(holder.pid), 'el proceso que tenía el puerto sigue vivo');
  } finally {
    holder.kill('SIGKILL');
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test('apagar no toca un proceso que no es una verificación', () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'verificar-test-'));
  const bystander = spawn('sleep', ['60'], { stdio: 'ignore' });
  try {
    const result = verificar(['apagar', String(bystander.pid)], { POS_VERIFICAR_ESTADO: stateDir });
    assert.notEqual(result.status, 0);
    assert.ok(alive(bystander.pid));
  } finally {
    bystander.kill('SIGKILL');
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test('apagar pide un PID válido', () => {
  const result = verificar(['apagar', 'abc'], {});
  assert.equal(result.status, 2);
  assert.match(result.stderr, /PID/);
});

test('arranca, responde en su puerto, se apaga por PID y no deja procesos', { timeout: 25 * 60 * 1000 }, async () => {
  const { web, api } = await pairOfPorts();
  const stateDir = mkdtempSync(join(tmpdir(), 'verificar-test-'));
  const env = { POS_VERIFICAR_PUERTO: String(web), POS_VERIFICAR_PUERTO_API: String(api), POS_VERIFICAR_ESTADO: stateDir };
  let pid;
  let family = [];
  try {
    const started = verificar([], env);
    assert.equal(started.status, 0, started.stderr + started.stdout);
    assert.match(started.stdout, new RegExp(`http://127\\.0\\.0\\.1:${web}`));
    pid = Number(/PID:\s*(\d+)/.exec(started.stdout)?.[1]);
    assert.ok(pid > 0, started.stdout);
    assert.doesNotMatch(started.stdout, /Propietario123|postgresql:\/\//i);

    const login = await fetch(`http://127.0.0.1:${web}/auth/login`);
    assert.equal(login.status, 200);
    const health = await fetch(`http://127.0.0.1:${api}/api/v1/health`);
    assert.equal(health.status, 200);

    const second = verificar([], env);
    assert.notEqual(second.status, 0);
    assert.match(second.stderr, new RegExp(`${pid}`));
    assert.ok(alive(pid), 'un segundo arranque no apaga el primero');

    family = [pid, ...descendantsOf(pid)];
    assert.ok(family.length > 3, 'el runner tiene server, client y base como hijos');

    const stopped = verificar(['apagar', String(pid)], env);
    assert.equal(stopped.status, 0, stopped.stderr + stopped.stdout);
    const survivors = family.filter(alive);
    assert.deepEqual(survivors, [], 'no quedan procesos vivos');
    const closed = await waitFor(async () => {
      try {
        await fetch(`http://127.0.0.1:${web}/auth/login`);
        return false;
      } catch {
        return true;
      }
    }, 5_000);
    assert.ok(closed, 'el puerto queda libre');
    assert.deepEqual(readdirSync(stateDir).filter((name) => name.startsWith('pg-')), []);
  } finally {
    if (pid && alive(pid)) verificar(['apagar', String(pid)], env);
    for (const child of family) if (alive(child)) process.kill(child, 'SIGKILL');
    rmSync(stateDir, { recursive: true, force: true });
    assert.ok(!existsSync(stateDir));
  }
});
