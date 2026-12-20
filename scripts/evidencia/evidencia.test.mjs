import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearAyudante } from './ayudante.mjs';
import { esConsultaDeLectura, nombreCaptura } from './nombres.mjs';

const LOGIN = `<!doctype html><title>login</title>
<label for="e">Correo electrónico</label><input id="e" type="email">
<label for="p">Contraseña</label><input id="p" type="password">
<button onclick="location.href = '/dashboard?quien=' + encodeURIComponent(document.getElementById('e').value)">Iniciar sesión</button>`;
const DASHBOARD = `<!doctype html><title>dashboard</title><body style="margin:0"><div style="height:2400px;background:#def">Inicio</div>`;

function appFalsa() {
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(request.url.startsWith('/auth/login') ? LOGIN : DASHBOARD);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

const ancho = (archivo) => readFileSync(archivo).readUInt32BE(16);
const alto = (archivo) => readFileSync(archivo).readUInt32BE(20);

test('los nombres de captura dicen la pantalla y el tamaño', () => {
  assert.equal(nombreCaptura('Ventas del día', 'laptop'), 'ventas-del-dia-laptop-1366.png');
  assert.equal(nombreCaptura('productos', 'celular'), 'productos-celular-390.png');
  assert.throws(() => nombreCaptura('productos', 'tablet'), /Tamaño desconocido/);
  assert.throws(() => nombreCaptura('???', 'laptop'), /letras ni números/);
});

test('solo se aceptan consultas de lectura', () => {
  assert.equal(esConsultaDeLectura('SELECT 1'), true);
  assert.equal(esConsultaDeLectura('  with a as (select 1) select * from a'), true);
  assert.equal(esConsultaDeLectura('delete from products'), false);
  assert.equal(esConsultaDeLectura('update products set name = 1'), false);
  assert.equal(esConsultaDeLectura('drop table products'), false);
});

test('entrar y capturar guardan la página completa en laptop y celular', async (t) => {
  const { server, url } = await appFalsa();
  const carpeta = mkdtempSync(join(tmpdir(), 'pos-evidencia-'));
  const ayudante = crearAyudante({ url, carpeta });
  t.after(async () => {
    await ayudante.cerrarTodo();
    server.close();
    rmSync(carpeta, { recursive: true, force: true });
  });

  const { page } = await ayudante.entrar('propietario');
  assert.match(page.url(), /\/dashboard\?quien=propietario%40pos\.test$/);
  const archivos = await ayudante.capturar(page, 'Inicio');

  assert.deepEqual(readdirSync(carpeta).sort(), ['inicio-celular-390.png', 'inicio-laptop-1366.png']);
  assert.equal(archivos.length, 2);
  assert.equal(ancho(join(carpeta, 'inicio-laptop-1366.png')), 1366);
  assert.equal(ancho(join(carpeta, 'inicio-celular-390.png')), 390);
  assert.ok(alto(join(carpeta, 'inicio-laptop-1366.png')) >= 2400);
});

test('un usuario desconocido falla sin mostrar claves', async (t) => {
  const { server, url } = await appFalsa();
  const ayudante = crearAyudante({ url, carpeta: tmpdir() });
  t.after(() => server.close());
  await assert.rejects(ayudante.entrar('fantasma'), (error) => {
    assert.match(error.message, /Usuario de prueba desconocido: fantasma/);
    assert.doesNotMatch(error.message, /123!/);
    return true;
  });
});
