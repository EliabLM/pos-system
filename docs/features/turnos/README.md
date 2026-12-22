# Turnos de caja

**Objetivo:** que toda venta pertenezca a un turno y que el cierre de cada caja
tenga un arqueo confiable. Un turno cerrado no se reabre (ADR 0001).

**Fecha:** 2026-12-04 · **Estado:** implementado (CC-POS-39, issue #77).

## Alcance de esta entrega

- Apertura: el administrador elige una caja libre de su tienda y cuenta la
  base en un campo vacío (#305: antes POS proponía lo contado en el último
  cierre y era fácil aceptarlo sin contar). Lo contado en el último cierre de
  esa caja se muestra solo como referencia; si la base es distinta, guarda
  `proposed_base` (ese último cierre) y `base_difference`. El propietario puede
  abrir en cualquier tienda.
- Las reglas de la apertura (opciones de caja, turno actual y abrir) viven en
  `@pos/core/shifts` (#305); la web y la API las llaman. En la API:
  `GET /api/v1/shifts/current`, `GET /api/v1/shifts/options` y
  `POST /api/v1/shifts`, este con `Idempotency-Key` obligatoria (ADR 0003). La
  app las usa en la pestaña Turno.
- Las reglas de retiros, ingresos y efectivo esperado también viven en el núcleo
  (#306: `@pos/core/shift-movements` y `@pos/core/shift-cash`). En la API:
  `GET /api/v1/shifts/current/summary` (ingresos, retiros y número de ventas,
  sin el efectivo esperado) y `POST /api/v1/shifts/{id}/movements`, este con
  `Idempotency-Key`.
- Como máximo un turno abierto por caja y por persona. Dos aperturas
  simultáneas no pueden ganar las dos: lo garantizan índices únicos parciales
  en PostgreSQL.
- Vender exige un turno abierto del que registra, en una caja de la tienda de
  la venta. La venta y sus pagos guardan `shift_id`.
- La venta rápida y la nueva venta preseleccionan el último vendedor usado en
  el turno abierto; si aún no hay ventas, el vendedor propio de la cuenta.
- Cierre ciego en dos pasos: primero se registra el efectivo contado y solo
  después POS muestra el esperado y el descuadre. La nota es obligatoria si el
  descuadre no es cero; el descuadre no bloquea el cierre.
- Conteo fijo y turno **En cierre** (#307): registrar el conteo lo guarda y pasa
  el turno de abierto a en cierre (`CLOSING`); ya no se puede cambiar. Cerrar
  recibe solo la nota y rechaza otro monto. Si el responsable se va tras contar,
  al volver (en la web o en la app) retoma el cierre agregando la nota. Un turno
  en cierre sigue ocupando su caja y a su responsable, y rechaza con 409 «Este
  turno está en cierre» ventas, abonos (registrarlos, editarlos o borrarlos),
  retiros, ingresos y las anulaciones que le sacarían efectivo, también la
  devolución que iría a él. El propietario sí puede anular una venta suya sin
  efectivo, y un abono cobrado en otro turno puede saldar una venta de él.
- Las reglas del cierre viven en `@pos/core/shift-close` (`countShift`,
  `closeShift`); la web y la API las llaman. En la API:
  `POST /api/v1/shifts/{id}/count` con `{ countedCash }` y
  `POST /api/v1/shifts/{id}/close` con `{ note }`, ambos con `Idempotency-Key`.
- Cierre forzado (CC-POS-43, #81, y #308): el propietario cierra el turno de otra
  persona. Si está abierto, cuenta él el efectivo, ve el esperado y el descuadre
  y cierra con la nota; si está en cierre, vale el conteo guardado y solo agrega
  la nota. Siempre queda con `forced = true`. En la API:
  `GET /api/v1/shifts/unclosed` (los turnos sin cerrar de la organización) y
  `POST /api/v1/shifts/{id}/force-close`, ambos solo para el propietario. La app
  los muestra en la pestaña Turno; la web ofrece «Cerrar a la fuerza» en el
  historial y usa las mismas reglas de `@pos/core/shift-close`. El propietario
  también puede usar `count` y `close` sobre un turno ajeno, y queda forzado.
- Retiros e ingresos: el responsable del turno registra una salida o entrada de
  efectivo que no es una venta, con monto y motivo obligatorios. El retiro baja
  el efectivo esperado y el ingreso lo sube; un retiro que dejaría el esperado
  en negativo se rechaza, sin decir cuánto se espera (el conteo del cierre es
  ciego). Ambos aparecen en el reporte de cierre con su motivo. No se editan ni
  se borran: un error se corrige con el movimiento contrario y su motivo.
- Reporte básico: base, cobros por medio de pago (efectivo y los demás como
  informativos), retiros e ingresos con su motivo, esperado, contado, descuadre,
  nota y número de ventas. El administrador ve sus turnos; el propietario, todos
  los de la organización.
- Historial y reporte en la API y la app (#309): las reglas viven en
  `@pos/core/shift-history`; la web y la API las llaman.
  `GET /api/v1/shifts` lista los turnos del más reciente al más antiguo, por
  cursor, con filtros `date` (día de apertura, hora de Colombia) y
  `cashRegisterId`. `GET /api/v1/shifts/{id}/report` trae los mismos datos que
  el reporte de la web: 409 si el turno no está cerrado, 403 si un
  administrador pide el de otro y 404 si es de otra organización. La app los
  muestra en la pestaña Turno, debajo del turno actual, con carga al deslizar.
- Reporte completo (CC-POS-44, issue #82): suma al básico la diferencia entre
  la base de la apertura y lo contado en el cierre anterior, las devoluciones,
  las ventas anuladas y la marca de cierre forzado. En `/dashboard/shifts`, el
  filtro de día y caja lista los turnos abiertos y cerrados de esa jornada
  (también los cortos): el propietario ve todos; el administrador, los suyos.
  En el tablero, «Cobros del día» reemplaza a «Estado de Caja».
- Efectivo esperado = base + pagos en efectivo + ingresos − retiros −
  devoluciones del turno.
- Anulaciones (CC-POS-42, issue #80): el administrador anula ventas de su
  turno abierto (el efectivo sale del esperado y el stock vuelve); en un turno
  cerrado o ajeno recibe 403. El propietario anula también ventas de turnos
  cerrados: el stock vuelve y se crea una **devolución** (movimiento `REFUND`
  ligado a la venta, una sola por venta) por lo cobrado en efectivo en turnos
  cerrados, en el turno abierto del propietario. Sin turno abierto la anulación
  falla con 409 y no guarda nada. El turno cerrado no cambia: su reporte sigue
  contando la venta anulada después del cierre y la lista en "Ventas anuladas"
  con la marca "Anulada después del cierre". El reporte del turno donde se
  entrega el dinero lista la devolución con su motivo.

## Reglas del spec 3 (#304)

El spec que lleva los turnos a la API y la app fija estas reglas, para la web y
la app. Cada una dice en qué issue se implementa.

| Regla | Issue | Estado |
| --- | --- | --- |
| **Base vacía:** la apertura no propone la base; lo contado en el último cierre es solo referencia. | #305 | Implementada |
| **Idempotencia:** toda escritura de la API (abrir, movimiento, contar, cerrar y cierre forzado) lleva `Idempotency-Key`, un UUID por intento. Misma clave y cuerpo repiten la respuesta sin repetir la operación; otro cuerpo, 422 (ADR 0003). | #305 y las siguientes | Implementada |
| **Conteo fijo:** lo contado en el primer paso del cierre se guarda y no se cambia; el segundo paso solo recibe la nota, obligatoria si hay descuadre. | #307 | Implementada |
| **En cierre:** al contar, el turno pasa de abierto a «En cierre» y no admite ventas, abonos, ingresos ni retiros, ni anular una venta suya o con un cobro en él, sea cual sea el medio de pago o el rol (#324); solo cerrarlo. Sigue contando como el turno abierto de su caja y de su responsable. | #307 | Implementada |
| **Cierre forzado de un turno en cierre:** el propietario usa el conteo ya guardado del responsable, sin recontar, y solo escribe la nota. Con el turno abierto exige su propio conteo. Siempre queda marcado como forzado. | #308 | Implementada |
| **Historial y reporte:** el administrador ve sus turnos y el propietario todos; solo un turno cerrado tiene reporte. | #309 | Implementada |

## Dónde está

- Schema y migración: `pos-system-server/prisma/schema.prisma` y
  `pos-system-server/prisma/migrations/20261204000000_cash_shifts/`
  (turnos) y `20261204010000_cash_movements/` (retiros e ingresos).
- Reglas compartidas, en `packages/core/src/adapters/prisma/`: `shifts.ts`
  (apertura), `shift-movements.ts` y `shift-cash.ts` (retiros, ingresos y
  efectivo esperado) y `shift-history.ts` (historial y reporte).
- Web: `pos-system-client/src/hooks/useShifts.ts` llama a la API con `@pos/api-client` (`src/lib/api/shifts.ts` adapta las respuestas a lo que pintan las pantallas); ya no tiene actions (#672).
- API: `pos-system-server/src/shifts/`. App: `pos-system-app/src/features/shift/`.
- Pantalla: `/dashboard/shifts`.
- Integración con la venta: `src/actions/sale/sale-transaction.ts`.

## Cómo probarlo

`test:db` necesita PostgreSQL real (no mocks):

```bash
# Postgres local del compose (sin compilar imágenes de la app)
docker compose up -d db

# desde pos-system-client/
export DATABASE_URL='postgresql://pos:pos@localhost:5432/pos'
export DIRECT_URL="$DATABASE_URL"
export NODE_ENV=test

pnpm db:generate                       # schema del server → cliente generado
POS_SEED_ALLOW_RESET=1 pnpm db:seed    # base descartable
pnpm test:db
```

El E2E P0 del camino completo usa la cuenta `turno@pos.test` /
`Turno123!`, que arranca sin turno abierto:

```bash
# con el stack local arriba
POS_SEED_ALLOW_RESET=1 pnpm exec playwright test e2e/shift-p0.spec.ts
```

## Reglas en la base

- `cash_shifts`: `UNIQUE (cash_register_id) WHERE status <> 'CLOSED'` y
  `UNIQUE (opened_by_id) WHERE status <> 'CLOSED'`. Un turno `CLOSING` exige
  conteo, esperado y descuadre (`CHECK`).
- `cash_movements`: `amount > 0` y `reason` no vacío; el turno debe existir, ser
  de la misma organización y estar abierto (trigger `BEFORE INSERT/UPDATE`).
- Un trigger rechaza cualquier `UPDATE` de un turno ya cerrado, y en uno en
  cierre solo deja pasarlo a cerrado sin tocar la base ni el conteo.
- Triggers en `sales`, `sale_payments` y `sale_items` rechazan inserciones y
  actualizaciones cuando el turno asociado no está abierto. La única excepción
  en `sales` es saldar o reabrir una venta a crédito (abonos) y pasarla a
  `CANCELLED` con `cancelled_at` y sus notas, salvo que tenga efectivo cobrado
  en un turno en cierre.
- Esos triggers leen el turno con `FOR SHARE`: una escritura simultánea con el
  conteo espera y ve el estado nuevo.
- Migraciones del estado en cierre: `20261209010000_cash_shift_closing_status` y
  `20261209020000_cash_shift_closing_rules` (solo añaden).
- `cash_movements`: `REFUND` exige `sale_id` y los demás tipos no lo llevan; una
  venta tiene como máximo una devolución (índice único parcial).
- RLS por organización, igual que el resto de tablas de tenant.
