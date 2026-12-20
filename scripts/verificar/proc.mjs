import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, readlinkSync } from 'node:fs';

export const RUNNER_MARKER = 'ejecutar';

export function cmdline(pid) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
  } catch {
    return [];
  }
}

export function procState(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { state: rest[0], ppid: Number(rest[1]) };
  } catch {
    return null;
  }
}

export function isAlive(pid) {
  const info = procState(pid);
  return info !== null && info.state !== 'Z' && info.state !== 'X';
}

export function childrenMap() {
  const map = new Map();
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    const info = procState(entry);
    if (!info) continue;
    map.set(info.ppid, [...(map.get(info.ppid) ?? []), Number(entry)]);
  }
  return map;
}

export function descendants(pid) {
  const map = childrenMap();
  const found = [];
  const queue = [pid];
  while (queue.length) {
    for (const child of map.get(queue.shift()) ?? []) {
      found.push(child);
      queue.push(child);
    }
  }
  return found;
}

export function isRunner(pid, script) {
  const args = cmdline(pid);
  return args.length >= 3 && args[1] === script && args[2] === RUNNER_MARKER;
}

export function runnerAbove(pid, script) {
  let current = pid;
  while (current > 1) {
    if (isRunner(current, script)) return current;
    const info = procState(current);
    if (!info) return null;
    current = info.ppid;
  }
  return null;
}

export function portOwner(port) {
  let out = '';
  try {
    out = execFileSync('ss', ['-ltnpH', `sport = :${port}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
  if (!out.trim()) return null;
  const match = /\("([^"]*)",pid=(\d+)/.exec(out);
  return match ? { name: match[1], pid: Number(match[2]) } : { name: null, pid: null };
}

export function worktreeOf(pid) {
  try {
    const cwd = readlinkSync(`/proc/${pid}/cwd`);
    const top = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return top || cwd;
  } catch {
    return null;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitGone(pids, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!pids.some(isAlive)) return true;
    await sleep(200);
  }
  return !pids.some(isAlive);
}

export async function terminateTree(pid, { graceMs = 30_000 } = {}) {
  const family = [pid, ...descendants(pid)];
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return { family, survivors: family.filter(isAlive) };
  }
  await waitGone(family, graceMs);
  for (const member of family) {
    if (isAlive(member)) {
      try {
        process.kill(member, 'SIGKILL');
      } catch {
        continue;
      }
    }
  }
  await waitGone(family, 5_000);
  return { family, survivors: family.filter(isAlive) };
}
