# Ventas

**Objetivo:** vender desde la web y desde la app con las mismas reglas, que viven
una sola vez en el núcleo (ADR 0002). Spec 4 de la migración a una API (#317).

**Fecha:** 2026-12-09 · **Estado:** crear venta implementado (#325). Siguen la lista
y el detalle, los abonos y anular.

## Crear venta

El caso de uso es `createSale` de `@pos/core/sales`. La web (`createSaleForActor`,
server action `createSale`) y la API (`POST /api/v1/sales`) lo llaman dentro de una
transacción; la API, además, dentro de `runIdempotent()` con la `Idempotency-Key`
(ADR 0003).

Reglas que no cambian:

- Toda venta pertenece a un turno abierto de quien la registra (ADR 0001), en una
  caja de la tienda de la venta. Sin turno abierto: 409 «No tienes un turno abierto
  en esta tienda. Abre un turno para vender». Con el turno en cierre: 409 «Este
  turno está en cierre».
- El administrador vende solo en su tienda (sin tienda asignada, 403) y a precio de
  lista: si envía otro precio es porque cambió mientras armaba la venta, 403 «El
  precio de … cambió. Recarga la venta». El propietario cambia el precio de una
  línea y una rebaja queda auditada (`sale.discount_applied`).
- Productos, unidades de medida, medios de pago, vendedor y cliente son de la
  organización y están activos.
- El stock se comprueba y se descuenta dentro de la transacción, con los productos
  bloqueados en orden: de dos ventas a la vez sobre la última unidad solo pasa una.
  Sin stock suficiente, 409 con `shortages`: por producto, cuánto pide la venta y
  cuánto hay. La web lo sigue respondiendo como 400 con `stockShortages`.
- El número es el siguiente del consecutivo de la tienda; una venta rechazada no
  consume número.
- Una venta con fecha anterior (solo web y API; la app vende con la fecha de hoy)
  registra sus pagos con esa fecha (#198).

Reglas nuevas (#325), en la web y en la API:

- Una venta pagada lleva pagos que suman exactamente el total. Se rechaza la
  pagada sin pagos, que antes se aceptaba (la venta rápida ya envía su pago en
  efectivo).
- Una venta a crédito (`PENDING` en la base, `CREDIT` en la API) exige fecha de
  vencimiento. Puede llevar un pago inicial, nunca más que el total.
- El medio de pago «Crédito» se rechaza con 422: el crédito se expresa con el estado
  de la venta. La nueva venta de la web ya no lo ofrece. Las ventas antiguas con ese
  medio no se tocan.

Todas las comprobaciones son lecturas que corren antes de la primera escritura, así
que un rechazo nunca sigue a un error de PostgreSQL dentro de la transacción de la
idempotencia.

## En la API

`POST /api/v1/sales` vende en la tienda del turno abierto de quien llama: no recibe
la tienda. La respuesta (`Sale`) trae número, estado (`PAID`, `CREDIT` o
`CANCELLED`; el `OVERDUE` antiguo sale como `CREDIT`), `overdue` calculado con la
fecha de vencimiento, total, `paid`, `balance` (saldo por cobrar), productos y pagos
con el turno donde entró cada uno. Detalle de errores en
`pos-system-server/README.md`.

## En la app

La pestaña **Vender** (`pos-system-app/src/features/sell/`): carrito con la búsqueda
de productos, vendedor obligatorio, cliente opcional, cobro con uno o varios medios
o a crédito con vencimiento. Ver `pos-system-app/README.md`.
