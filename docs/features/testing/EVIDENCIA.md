# Capturas y consulta a la base antes del PR

Con la app de [`pnpm verificar`](./VERIFICAR.md) levantada, tres comandos de la raíz sacan la evidencia del PR (spec #583, #585): capturas de página completa, capturas de antes y después, y una consulta de solo lectura a la base local.

## Capturas: `pnpm capturas`

```bash
pnpm capturas <guion.mjs> [--salida <carpeta>]               # contra la app que ya levantó pnpm verificar
pnpm capturas <guion.mjs> <commit-base> [--salida <carpeta>]  # antes y después, solo
```

El recorrido de cada issue es un guion de pocas líneas que **vive fuera del repo** (tu carpeta temporal) y exporta una función que recibe `entrar`, `capturar` y `url`:

```js
export default async ({ entrar, capturar, url }) => {
  const { page } = await entrar('propietario');
  await page.goto(`${url}/dashboard/products`, { waitUntil: 'networkidle' });
  await page.getByText('Producto A', { exact: true }).waitFor();
  await capturar(page, 'productos');
};
```

- `entrar(usuario)` abre Chromium, inicia sesión por el formulario con ese usuario de la semilla y devuelve `{ page, url, cerrar }`. Los usuarios son `propietario`, `administrador`, `turno`, `conflict`, `lock`, `trash`, `aislamiento-propietario` y `aislamiento-administrador` (ver [VERIFICAR.md](./VERIFICAR.md)). Nunca imprime la clave; un nombre desconocido falla listando solo los nombres.
- `capturar(page, pantalla)` guarda la página completa en laptop (1366 px) y en celular (390 px), con el nombre `<pantalla>-laptop-1366.png` y `<pantalla>-celular-390.png`, y oculta el indicador de Next. Antes de capturar, espera a que el guion haya dejado la pantalla en el estado que importa (con datos, vacía, con error): una captura con esqueletos no sirve.
- La carpeta por defecto es `evidencia/` de la raíz, ignorada por git. Al terminar, el comando lista los errores de la app que vio (errores de JavaScript y respuestas 5xx).
- Reutiliza el `@playwright/test` de `pos-system-client` y el Chromium que ya está en `~/.cache/ms-playwright`; no instala navegadores.

### Antes y después

Con un commit base (`origin/main`, un SHA), el comando:

1. crea un worktree temporal en ese commit y corre su `pnpm verificar`;
2. recorre el guion y guarda las capturas en `antes/`;
3. apaga esa app por PID y borra el worktree temporal;
4. solo entonces levanta la de tu rama, recorre el guion y guarda las capturas en `despues/`, y la apaga por PID.

Nunca hay dos servidores a la vez: si no puede apagar el primero, se detiene. Mientras corre, el puerto 3101 debe estar libre (no tengas `pnpm verificar` levantado). El commit base debe ser posterior a #584, porque es el que trae `pnpm verificar`. Tarda unos 4 minutos. La rama se levanta tal como está en el disco, con o sin commit.

Úsalo solo cuando el issue cambia una pantalla que ya existía; en las demás basta la corrida sin commit base.

## Consulta: `pnpm consulta`

```bash
pnpm consulta "SELECT name, sku FROM products ORDER BY sku" --salida evidencia/consulta.txt
```

Corre la consulta en la base desechable de la app que levantó `pnpm verificar` y la imprime; con `--salida` guarda la consulta y su resultado como texto.

- Es de solo lectura: solo acepta consultas que empiezan con `SELECT`, `WITH`, `TABLE`, `VALUES`, `EXPLAIN` o `SHOW`, y se conecta con el rol `pos_lectura`, que el arranque crea con `SELECT` únicamente y `default_transaction_read_only`. Ve todos los negocios (sin RLS): filtra por `"organizationId"` cuando importe.
- Pide solo las columnas que importan y no consultes `accounts`, `sessions` ni `verifications`: el script de subida rechaza los textos con claves, tokens o cookies.
- Los datos son los de la semilla sintética, nunca de producción. Cuando termines, apaga la app con `pnpm verificar apagar <PID>`.

## Subir la evidencia

```bash
~/org/CLAUDE-VM/scripts/subir-evidencia.sh pos-system <rama> evidencia
```

Imprime el Markdown con las imágenes y los textos para la sección Evidencia del PR. Las capturas van en el cuerpo del PR, nunca en commits.

## Check de CI: evidencia-pr

El workflow `evidencia-pr.yml` revisa el cuerpo de cada PR al abrirlo, editarlo, reabrirlo y al subir commits. Editar solo el cuerpo lo vuelve a correr: no hace falta un commit.

- El tipo sale del prefijo del título (Conventional Commits).
- `feat`, `fix`, `hotfix`, `refactor` y `perf` exigen las secciones `## Cómo se probó` y `## Evidencia`. Evidencia lleva al menos una imagen o una línea `Sin cambio visible: <motivo>` con el motivo escrito.
- `chore`, `docs`, `ci`, `test` y `build` (y cualquier otro tipo, como `style`) exigen solo `## Cómo se probó`.
- Los PR de Dependabot pasan sin revisar el cuerpo.
- Los encabezados valen con cualquier nivel (`#` a `######`), sin importar mayúsculas, tildes ni dos puntos finales; una sección vacía cuenta como faltante, y un encabezado o una imagen dentro de un bloque de código no cuentan.
- Si falla, el mensaje lista lo que falta, sección por sección.

La regla es la función pura `checkPrEvidence` de `scripts/ci/pr-evidence.mjs`, con sus pruebas en `scripts/ci/pr-evidence.test.mjs` (`node --test scripts/ci/pr-evidence.test.mjs`; el CI las corre con las demás de `scripts/ci`). El workflow tiene permisos de solo lectura y pasa el título, el cuerpo y el autor por variables de entorno, nunca dentro de `run`.

## Prueba

```bash
pnpm test:evidencia
```

Levanta una app falsa con un inicio de sesión y una página larga, y comprueba que `entrar` y `capturar` guardan las dos capturas con su nombre y ancho, que un usuario desconocido no muestra claves y que la consulta rechaza todo lo que no sea lectura. No corre en el CI.
