import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { SCRIPT, ROOT, logFile, nodeBin, ports, readState, stateByPid, stateDir, stateFile } from './config.mjs';
import { isAlive, isRunner, portOwner, runnerAbove, terminateTree, worktreeOf } from './proc.mjs';

const USAGE = `Uso:
  pnpm verificar                 levanta la app de este worktree (web y API)
  pnpm verificar apagar <PID>    apaga por PID esa verificación y sus hijos`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fail(message, code = 1) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function describeOccupant(port) {
  const owner = portOwner(port);
  if (!owner) return null;
  if (owner.pid === null) return `El puerto ${port} está ocupado por un proceso que no puedo identificar (de otro usuario).`;
  const tree = worktreeOf(owner.pid);
  const runner = runnerAbove(owner.pid, SCRIPT);
  const where = tree ? `del worktree ${tree}` : 'de un directorio que no pude saber';
  const hint = runner
    ? `Es una verificación en marcha: pnpm verificar apagar ${runner}`
    : 'No es una verificación de este comando; no lo apago.';
  return `El puerto ${port} lo tiene el proceso ${owner.name ?? '?'} (PID ${owner.pid}), ${where}.\n${hint}`;
}

async function start() {
  const { web, api } = ports();
  const env = process.env;

  const previous = readState(web);
  if (previous && isRunner(previous.pid, SCRIPT)) {
    fail(
      `Ya hay una verificación (PID ${previous.pid}, ${previous.estado}) del worktree ${previous.worktree}.\n` +
        `No la apago: pnpm verificar apagar ${previous.pid}`,
    );
  }
  for (const port of [web, api]) {
    const occupied = describeOccupant(port);
    if (occupied) fail(occupied);
  }

  try {
    nodeBin(env);
  } catch (error) {
    fail(error.message);
  }

  mkdirSync(stateDir(env), { recursive: true });
  rmSync(stateFile(web, env), { force: true });
  const log = logFile(web, env);
  const fd = openSync(log, 'w');
  const runner = spawn(process.execPath, [SCRIPT, 'ejecutar'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', fd, fd],
    env,
  });
  closeSync(fd);
  runner.unref();
  const pid = runner.pid;
  process.stdout.write(`Preparando la app de ${ROOT} (el PID del arranque es ${pid}; log en ${log})\n`);

  let shown = '';
  const deadline = Date.now() + 20 * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(1000);
    const state = readState(web, env);
    if (state && state.mensaje !== shown) {
      shown = state.mensaje;
      process.stdout.write(`  ${shown}\n`);
    }
    if (state?.estado === 'listo') {
      process.stdout.write(
        [
          '',
          'App de POS lista',
          `  Web:    http://127.0.0.1:${web}`,
          `  API:    http://127.0.0.1:${api}/api/v1`,
          `  PID:    ${pid}`,
          `  Apagar: pnpm verificar apagar ${pid}`,
          `  Log:    ${log}`,
          '  Usuarios de prueba: docs/features/testing/VERIFICAR.md',
          '',
        ].join('\n'),
      );
      return;
    }
    if (!isAlive(pid) || state?.estado === 'error') {
      const tail = readFileSync(log, 'utf8').trim().split('\n').slice(-25).join('\n');
      if (isAlive(pid)) await terminateTree(pid);
      fail(`No pude levantar la app: ${state?.mensaje ?? 'el arranque terminó'}\n${tail}`);
    }
  }
  await terminateTree(pid);
  fail('La app no respondió en 20 minutos; la apagué.');
}

async function stop(arg) {
  const pid = Number(arg);
  if (!/^\d+$/.test(arg ?? '') || pid <= 1) fail(`Falta un PID válido.\n${USAGE}`, 2);
  if (!isAlive(pid)) fail(`No hay un proceso con PID ${pid}.`);
  if (!isRunner(pid, SCRIPT)) {
    fail(`El PID ${pid} no es una verificación de POS: no lo apago. Usa el PID que imprimió pnpm verificar.`);
  }
  const { family, survivors } = await terminateTree(pid);
  if (survivors.length > 0) fail(`Siguen vivos: ${survivors.join(', ')}`);
  process.stdout.write(`Apagado el PID ${pid} y sus ${family.length - 1} hijos.\n`);
  const found = stateByPid(pid);
  if (found) {
    if (found.state.datos && existsSync(found.state.datos)) rmSync(found.state.datos, { recursive: true, force: true });
    rmSync(found.file, { force: true });
  }
}

const [command, arg] = process.argv.slice(2);
if (command === 'ejecutar') {
  const { ejecutar } = await import('./runner.mjs');
  await ejecutar();
} else if (command === undefined) {
  await start();
} else if (command === 'apagar') {
  await stop(arg);
} else {
  fail(USAGE, 2);
}
