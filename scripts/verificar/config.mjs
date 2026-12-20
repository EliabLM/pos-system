import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPT = fileURLToPath(new URL('./index.mjs', import.meta.url));
export const ROOT = resolve(dirname(SCRIPT), '..', '..');

export function ports(env = process.env) {
  const web = Number(env.POS_VERIFICAR_PUERTO ?? 3101);
  const api = Number(env.POS_VERIFICAR_PUERTO_API ?? web + 1);
  return { web, api };
}

export function stateDir(env = process.env) {
  return env.POS_VERIFICAR_ESTADO ?? join(env.XDG_STATE_HOME ?? join(homedir(), '.local', 'state'), 'pos-verificar');
}

export function stateFile(web, env = process.env) {
  return join(stateDir(env), `${web}.json`);
}

export function logFile(web, env = process.env) {
  return join(stateDir(env), `${web}.log`);
}

export function readState(web, env = process.env) {
  try {
    return JSON.parse(readFileSync(stateFile(web, env), 'utf8'));
  } catch {
    return null;
  }
}

export function nodeBin(env = process.env) {
  const wanted = readFileSync(join(ROOT, '.nvmrc'), 'utf8').trim().split('.')[0];
  const candidates = [env.POS_VERIFICAR_NODE, process.execPath, join(homedir(), 'node24', 'node', 'bin', 'node')];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate) && majorOf(candidate) === wanted) return candidate;
  }
  throw new Error(`No encontré Node ${wanted} (.nvmrc). Pon su ruta en POS_VERIFICAR_NODE.`);
}

function majorOf(bin) {
  try {
    return execFileSync(bin, ['-p', 'process.versions.node.split(".")[0]'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

export function postgresBin(env = process.env) {
  if (env.POS_VERIFICAR_PG_BIN) return env.POS_VERIFICAR_PG_BIN;
  const base = '/usr/lib/postgresql';
  const versions = readdirSafe(base)
    .map(Number)
    .filter((v) => v >= 15 && existsSync(join(base, String(v), 'bin', 'initdb')))
    .sort((a, b) => b - a);
  if (versions.length === 0) {
    throw new Error('No encontré PostgreSQL 15 o más (initdb). Pon su carpeta bin en POS_VERIFICAR_PG_BIN.');
  }
  return join(base, String(versions[0]), 'bin');
}

export function stateByPid(pid, env = process.env) {
  for (const name of readdirSafe(stateDir(env))) {
    if (!name.endsWith('.json')) continue;
    try {
      const state = JSON.parse(readFileSync(join(stateDir(env), name), 'utf8'));
      if (state.pid === pid) return { state, file: join(stateDir(env), name) };
    } catch {
      continue;
    }
  }
  return null;
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
