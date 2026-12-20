import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAMANOS, USUARIOS, nombreCaptura } from './nombres.mjs';

const clientPackage = fileURLToPath(new URL('../../pos-system-client/package.json', import.meta.url));
const { chromium } = createRequire(clientPackage)('@playwright/test');

const OCULTAR_INDICADOR_DE_NEXT = 'nextjs-portal { display: none !important; }';
const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function crearAyudante({ url, carpeta }) {
  const abiertos = [];
  const errores = [];

  async function entrar(usuario = 'propietario') {
    const credenciales = USUARIOS[usuario];
    if (!credenciales) {
      throw new Error(`Usuario de prueba desconocido: ${usuario}. Los que hay: ${Object.keys(USUARIOS).join(', ')}.`);
    }
    const browser = await chromium.launch();
    abiertos.push(browser);
    const context = await browser.newContext({
      viewport: TAMANOS.laptop,
      locale: 'es-CO',
      timezoneId: 'America/Bogota',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (error) => errores.push(`error JS: ${error.message.slice(0, 150)}`));
    page.on('response', (response) => {
      if (response.status() >= 500) errores.push(`${response.status()} ${response.url().replace(url, '')}`);
    });

    await page.goto(`${url}/auth/login`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel(/correo electrónico/i).fill(credenciales.correo);
    await page.getByLabel(/^contraseña$/i).fill(credenciales.clave);
    await page.getByRole('button', { name: /iniciar sesión/i }).click();
    await page.waitForURL((destino) => !destino.pathname.startsWith('/auth/login'), { timeout: 60_000 }).catch(() => {
      throw new Error(`No pude entrar como ${usuario}: la página siguió en el inicio de sesión.`);
    });
    return { page, url, cerrar: () => browser.close() };
  }

  async function capturar(page, pantalla) {
    mkdirSync(carpeta, { recursive: true });
    const archivos = [];
    for (const [tamano, medida] of Object.entries(TAMANOS)) {
      await page.setViewportSize(medida);
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      await page.addStyleTag({ content: OCULTAR_INDICADOR_DE_NEXT });
      await pausa(400);
      const archivo = join(carpeta, nombreCaptura(pantalla, tamano));
      await page.screenshot({ path: archivo, fullPage: true });
      archivos.push(archivo);
    }
    await page.setViewportSize(TAMANOS.laptop);
    return archivos;
  }

  async function cerrarTodo() {
    await Promise.all(abiertos.splice(0).map((browser) => browser.close().catch(() => {})));
  }

  return { entrar, capturar, cerrarTodo, errores, url };
}
