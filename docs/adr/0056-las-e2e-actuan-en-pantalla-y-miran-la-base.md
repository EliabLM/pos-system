# Las E2E actúan en la pantalla y miran la base para comprobar

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#436, spec #424).
> **Aplica a:** `pos-system-client/e2e/`, `playwright.config.ts` y `prisma/seed.ts` del client.

Las E2E prueban la app como la usa una persona: lo que la prueba dice comprobar se hace en la pantalla, y la base se lee para confirmar que quedó escrito. Así cubren la server action, la autorización y la base a la vez.

Algunas specs escriben además en la base, para preparar lo que la prueba necesita. Por ejemplo: nombres largos, el stock que «otra caja» se lleva, otro movimiento de inventario, el turno en otra tienda, un centenar de ventas viejas o la conexión de un asistente (aceptar el permiso se prueba en la API). Para probar que no se puede usar una tienda o un proveedor de otra organización, se cambia un argumento de la petición real de la server action; la action no se simula.

## Cómo corren

- Playwright no levanta la app. `globalSetup` espera a que responda `/auth/login` y vuelve a sembrar la base. El reseed exige `POS_SEED_ALLOW_RESET=1`, y `E2E_SKIP_SEED=1` lo salta (así corre el CI, que siembra en un paso anterior).
- El seed corre con `tsx`, que no carga el `.env`. Sin `DATABASE_URL` ni `DIRECT_URL`, `globalSetup` le pasa la base del `docker compose` local.
- **Un solo worker.** La app corre en un solo contenedor y el inicio de sesión cuesta un bcrypt de coste 12: con varios a la vez, las pruebas fallan por tiempo de espera. La configuración pide 2 cuando hay `CI`, pero el workflow pasa `--workers=1`.
- En el CI la app corre con el rol `pos_app`, con RLS; las consultas de comprobación usan el usuario del trabajo.

## El seed

Borra y vuelve a crear los datos en una sola transacción. `seed-guard.ts` lo limita a bases locales (`pos`, `pos_seed` o `pos_test`) y lo impide en producción.

- Los ids cambian en cada corrida (UUIDv7). Una spec busca por nombre o consultando; no escribe un id fijo.
- Escribe las filas sin pasar por los casos de uso, así que repite lo que ellos harían: la venta histórica descuenta el stock y deja su movimiento. Como la base solo deja vender en un turno abierto ([0001](./0001-turno-cerrado-inmutable.md)), su turno se crea abierto, recibe la venta y se cierra.
- Deja un turno abierto a `propietario@pos.test`, `administrador@pos.test` y `conflict@pos.test`, y ninguno a `turno@pos.test`, que usan las specs que abren su propio turno (turnos, abonos y dinero tecleado).
- La segunda organización repite nombres y códigos de la primera a propósito: tienen que poder convivir.

## Cuidados al escribir una prueba

- **Una spec no hereda turnos de otra.** La de turnos y la de abonos cierran al empezar lo que haya quedado abierto de `turno@pos.test`, y la de abonos también al terminar. La de la lista de ventas crea su propio cajero y turno, y fecha sus ventas antes que las demás para que las recientes sigan arriba.
- **`loginUI` espera el menú de usuario,** que solo está cuando el panel terminó de cargar; navegar antes aborta el siguiente `goto`.
- **`cookies()` recibe URLs, no nombres:** se piden todas y se filtran con `isSessionCookie`.
- **El dinero se teclea tecla por tecla.** `fill` pone el valor de una vez y no pasa por la máscara. Después de elegir en una lista se espera a que el foco vuelva, o la selección del texto se pierde. Antes de abrir un menú de una fila se espera a que termine la búsqueda, porque al redibujar la tabla lo cierra.
- **Una medida de diseño se toma de una sola vez,** porque el diálogo se desliza al cambiar el ancho. Lo recortado no deja barra de desplazamiento, así que se mide cada campo. Para ver que un mensaje de tabla no sale cortado se desplaza solo en vertical: desplazar de lado escondería el fallo.
- **El tiempo de espera de un refresco tiene que demostrar algo.** Para probar el botón «Actualizar» se espera menos que el refresco solo; un cambio que cae justo después de un refresco espera un intervalo entero más la petición. Para probar el intervalo en sí, la prueba controla el reloj de la página (`page.clock`) y lo adelanta: esperar en tiempo real lo mismo que dura el intervalo falla cuando la petición tarda más que lo que ya llevaba corrido (#471).
