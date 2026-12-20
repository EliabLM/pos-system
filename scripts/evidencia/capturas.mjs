import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, nodeBin, ports, stateDir } from '../verificar/config.mjs';
import { crearAyudante } from './ayudante.mjs';

const USO = `Uso: pnpm capturas <guion.mjs> [<commit-base>] [--salida <carpeta>]
  Sin commit base: recorre el guion contra la app que ya levantó pnpm verificar y
  guarda las capturas en la carpeta de salida (por defecto evidencia/, ignorada por git).
  Con commit base: levanta ese commit en un worktree temporal, saca las capturas en
  antes/, lo apaga por PID y luego levanta esta rama y las saca en despues/.

  El guion vive fuera del repo y exporta una función:
    export default async ({ entrar, capturar, url }) => {
      const { page } = await entrar('propietario');
      await page.goto(url + '/dashboard/products');
      await capturar(page, 'productos');
    };`;

export function leerArgumentos(argv) {
  const posicionales = [];
  let salida = join(ROOT, 'evidencia');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--salida') {
      if (!argv[i + 1]) throw new Error(`Falta la carpeta después de --salida.\n${USO}`);
      salida = resolve(argv[++i]);
    } else {
      posicionales.push(argv[i]);
    }
  }
  const [guion, base, ...sobran] = posicionales;
  if (!guion || sobran.length > 0) throw new Error(USO);
  return { guion: resolve(guion), base: base ?? null, salida };
}

function ejecutar(comando, argumentos, opciones = {}) {
  const resultado = spawnSync(comando, argumentos, { encoding: 'utf8', ...opciones });
  if (resultado.status !== 0) throw new Error(`${comando} ${argumentos.join(' ')} falló:\n${resultado.stderr || resultado.stdout}`);
  return resultado.stdout.trim();
}

function levantar(raiz, env) {
  return new Promise((resolver, rechazar) => {
    const proceso = spawn(nodeBin(env), [join(raiz, 'scripts', 'verificar', 'index.mjs')], { cwd: raiz, env, stdio: ['ignore', 'pipe', 'inherit'] });
    let salida = '';
    proceso.stdout.on('data', (trozo) => {
      salida += trozo;
      process.stderr.write(trozo);
    });
    proceso.once('error', rechazar);
    proceso.once('exit', (codigo) => {
      const pid = salida.match(/PID:\s+(\d+)/)?.[1];
      if (codigo === 0 && pid) resolver(Number(pid));
      else rechazar(new Error(`No pude levantar la app de ${raiz} (código ${codigo}).`));
    });
  });
}

function apagar(raiz, pid, env) {
  const resultado = spawnSync(nodeBin(env), [join(raiz, 'scripts', 'verificar', 'index.mjs'), 'apagar', String(pid)], { encoding: 'utf8', env });
  process.stderr.write(resultado.stdout + resultado.stderr);
  if (resultado.status !== 0) throw new Error(`No pude apagar el PID ${pid}: no sigo para no dejar dos servidores a la vez.`);
}

async function recorrer(guion, url, carpeta) {
  const ayudante = crearAyudante({ url, carpeta });
  try {
    const { default: recorrido } = await import(pathToFileURL(guion).href);
    if (typeof recorrido !== 'function') throw new Error('El guion debe exportar por defecto una función async.');
    await recorrido({ entrar: ayudante.entrar, capturar: ayudante.capturar, url });
  } finally {
    await ayudante.cerrarTodo();
  }
  if (ayudante.errores.length > 0) process.stderr.write(`Errores de la app durante el recorrido:\n  ${ayudante.errores.join('\n  ')}\n`);
}

async function conAppLevantada(raiz, env, tarea) {
  const pid = await levantar(raiz, env);
  try {
    await tarea();
  } finally {
    apagar(raiz, pid, env);
  }
}

export async function principal(argv, env = process.env) {
  const { guion, base, salida } = leerArgumentos(argv);
  if (!existsSync(guion)) throw new Error(`No existe el guion: ${guion}`);
  const { web } = ports(env);
  const url = `http://127.0.0.1:${web}`;

  if (!base) {
    await recorrer(guion, url, salida);
    return [salida];
  }

  const sha = ejecutar('git', ['rev-parse', '--verify', `${base}^{commit}`], { cwd: ROOT });
  const temporal = join(stateDir(env), `base-${sha.slice(0, 12)}`);
  mkdirSync(stateDir(env), { recursive: true });
  ejecutar('git', ['worktree', 'add', '--detach', temporal, sha], { cwd: ROOT });
  try {
    if (!existsSync(join(temporal, 'scripts', 'verificar', 'index.mjs'))) {
      throw new Error(`El commit ${sha.slice(0, 12)} no trae pnpm verificar: elige un commit base posterior a #584.`);
    }
    process.stderr.write(`\n== Antes: commit ${sha.slice(0, 12)}\n`);
    await conAppLevantada(temporal, env, () => recorrer(guion, url, join(salida, 'antes')));
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', temporal], { cwd: ROOT });
    rmSync(temporal, { recursive: true, force: true });
    spawnSync('git', ['worktree', 'prune'], { cwd: ROOT });
  }
  process.stderr.write('\n== Después: esta rama\n');
  await conAppLevantada(ROOT, env, () => recorrer(guion, url, join(salida, 'despues')));
  return [join(salida, 'antes'), join(salida, 'despues')];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  principal(process.argv.slice(2))
    .then((carpetas) => process.stdout.write(`Capturas en:\n${carpetas.map((c) => `  ${c}`).join('\n')}\n`))
    .catch((error) => {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    });
}
