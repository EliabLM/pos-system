import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isRunner } from '../verificar/proc.mjs';
import { SCRIPT, ports, postgresBin, readState } from '../verificar/config.mjs';
import { esConsultaDeLectura } from './nombres.mjs';

const USO = `Uso: pnpm consulta "<SELECT ...>" [--salida <archivo.txt>]
  Corre una consulta de solo lectura en la base de la app que levantó pnpm verificar
  y la imprime. Con --salida guarda la consulta y su resultado como texto.`;

export function leerArgumentos(argv) {
  const resto = [];
  let salida = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--salida') {
      salida = argv[++i];
      if (!salida) throw new Error(`Falta el archivo después de --salida.\n${USO}`);
    } else {
      resto.push(argv[i]);
    }
  }
  const sql = resto.join(' ').trim();
  if (sql === '') throw new Error(USO);
  return { sql, salida };
}

export function consultar(sql, env = process.env) {
  if (!esConsultaDeLectura(sql)) {
    throw new Error('Solo se aceptan consultas de lectura: empieza con SELECT, WITH, TABLE, VALUES, EXPLAIN o SHOW.');
  }
  const { web } = ports(env);
  const estado = readState(web, env);
  if (!estado || estado.estado !== 'listo' || !estado.lectura || !isRunner(estado.pid, SCRIPT)) {
    throw new Error(`No hay una verificación lista en el puerto ${web}. Levántala con pnpm verificar.`);
  }
  const { puerto, usuario, clave, base } = estado.lectura;
  const resultado = spawnSync(
    join(postgresBin(env), 'psql'),
    ['-X', '-h', '127.0.0.1', '-p', String(puerto), '-U', usuario, '-d', base, '-v', 'ON_ERROR_STOP=1', '-P', 'pager=off', '-c', sql],
    { encoding: 'utf8', env: { ...env, PGPASSWORD: clave, PGOPTIONS: '-c default_transaction_read_only=on' } },
  );
  if (resultado.status !== 0) throw new Error(`La consulta falló:\n${resultado.stderr.trim()}`);
  return `Consulta: ${sql}\n\n${resultado.stdout}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const { sql, salida } = leerArgumentos(process.argv.slice(2));
    const texto = consultar(sql);
    process.stdout.write(texto);
    if (salida) {
      const archivo = resolve(salida);
      mkdirSync(dirname(archivo), { recursive: true });
      writeFileSync(archivo, texto);
      process.stdout.write(`Guardado en ${archivo}\n`);
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
