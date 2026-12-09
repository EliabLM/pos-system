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
- Reporte completo (CC-POS-44, issue #82): suma al básico la diferencia entre
  la base de la apertura y lo contado en el cierre anterior, las devoluciones,
  las ventas anuladas y la marca de cierre forzado. En `/dashboard/shifts`, el
  filtro de día y caja lista los turnos abiertos y cerrados de esa jornada
  (también los cortos): el propietario ve todos; el administrador, los suyos.
  En el tablero, «Cobros del día» reemplaza a «Estado de Caja».
- Efectivo esperado = base + pagos en efectivo + ingresos − retiros −
  devoluciones del turno. El cierre forzado queda para un ticket siguiente.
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

## Dónde está

- Schema y migración: `pos-system-server/prisma/schema.prisma` y
  `pos-system-server/prisma/migrations/20261204000000_cash_shifts/`
  (turnos) y `20261204010000_cash_movements/` (retiros e ingresos).
- Servicio y acciones: `pos-system-client/src/actions/shift/`.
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

- `cash_shifts`: `UNIQUE (cash_register_id) WHERE status = 'OPEN'` y
  `UNIQUE (opened_by_id) WHERE status = 'OPEN'`.
- `cash_movements`: `amount > 0` y `reason` no vacío; el turno debe existir, ser
  de la misma organización y estar abierto (trigger `BEFORE INSERT/UPDATE`).
- Un trigger rechaza cualquier `UPDATE` de un turno ya cerrado.
- Triggers en `sales`, `sale_payments` y `sale_items` rechazan inserciones y
  actualizaciones cuando el turno asociado está cerrado. La única excepción en
  `sales` es saldar o reabrir una venta a crédito (abonos) y pasarla a
  `CANCELLED` con `cancelled_at` y sus notas.
- `cash_movements`: `REFUND` exige `sale_id` y los demás tipos no lo llevan; una
  venta tiene como máximo una devolución (índice único parcial).
- RLS por organización, igual que el resto de tablas de tenant.
