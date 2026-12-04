# Turnos de caja

**Objetivo:** que toda venta pertenezca a un turno y que el cierre de cada caja
tenga un arqueo confiable. Un turno cerrado no se reabre (ADR 0001).

**Fecha:** 2026-12-04 · **Estado:** implementado (CC-POS-39, issue #77).

## Alcance de esta entrega

- Apertura: el administrador elige una caja libre de su tienda y cuenta la
  base. POS propone lo contado en el último cierre de esa caja; si la base es
  distinta, guarda `proposed_base` y `base_difference`. El propietario puede
  abrir en cualquier tienda.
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
- Reporte básico: base, cobros por medio de pago (efectivo y los demás como
  informativos), esperado, contado, descuadre, nota y número de ventas. El
  administrador ve sus turnos; el propietario, todos los de la organización.
- Efectivo esperado = base + pagos en efectivo del turno. Retiros, ingresos,
  abonos, anulaciones y cierre forzado quedan para los tickets siguientes.

## Dónde está

- Schema y migración: `pos-system-server/prisma/schema.prisma` y
  `pos-system-server/prisma/migrations/20261204000000_cash_shifts/`.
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
- Un trigger rechaza cualquier `UPDATE` de un turno ya cerrado.
- Triggers en `sales`, `sale_payments` y `sale_items` rechazan inserciones y
  actualizaciones cuando el turno asociado está cerrado.
- RLS por organización, igual que el resto de tablas de tenant.
