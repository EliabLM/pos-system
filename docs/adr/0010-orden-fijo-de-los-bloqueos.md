# Las escrituras bloquean siempre en el mismo orden

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada con las ventas, los abonos y los turnos; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** ventas, abonos, turnos, ventas pendientes, compras y stock en `packages/core/src/adapters/prisma/` (`sales.ts`, `sale-cancel.ts`, `sale-payments.ts`, `pending-sales.ts`, `shift-*.ts`, `purchases.ts`, `stock.ts`, `stock-movements.ts`).

Dos personas venden, abonan, anulan y cierran turnos a la vez sobre las mismas filas. Cada operación bloquea lo que va a leer antes de decidir, y todas lo hacen en el mismo orden, para que se esperen en lugar de bloquearse entre sí:

1. la venta (`FOR UPDATE`);
2. los turnos: `FOR SHARE` quien escribe en ellos, `FOR UPDATE` el conteo, el cierre, los retiros y los ingresos. Si son varios, por id;
3. la venta pendiente de aprobación (`FOR UPDATE`);
4. el contador de ventas de la tienda;
5. los productos, por id (`FOR UPDATE`).

Una compra se bloquea antes que sus productos. Una operación que no usa un nivel se lo salta, pero no vuelve atrás.

**Excepción conocida (#444):** insertar los ítems de una venta ya deja un bloqueo compartido sobre cada producto, por su llave foránea, antes del paso 5. Dos ventas a la vez del mismo producto en tiendas distintas pueden cruzarse ahí, y PostgreSQL revierte una. En la misma tienda no pasa, porque el contador las pone en fila.

## Por qué

- **Venta antes que turnos.** Un abono y una anulación de la misma venta se esperan, y los pagos que lee la anulación son los definitivos. Dos abonos a la vez tampoco cobran más que el saldo.
- **`FOR SHARE` en el turno.** Varias ventas entran a la vez en el mismo turno, pero el conteo espera a las que están escribiendo, y la que llega después ve el turno en cierre. Sin el bloqueo entraría dinero en un turno ya contado.
- **`FOR UPDATE` en los retiros e ingresos.** Dos retiros a la vez calcularían el efectivo esperado con el mismo estado viejo y dejarían la caja en negativo.
- **Turno antes que venta pendiente.** Es el orden del cierre, que bloquea el turno y luego cancela sus pendientes. La aprobación hace lo mismo.
- **Productos por id.** Dos operaciones con los mismos productos en distinto orden se bloquearían entre sí. Por eso las líneas se ordenan por producto antes de guardarlas. No cubre el cruce de #444.

## Consecuencias

- Lo que se leyó antes de un bloqueo se vuelve a leer después: pudo cambiar durante la espera. Los abonos y el borrado de un movimiento de stock lo hacen así.
- Las reglas de la venta, el turno y los pagos se comprueban antes de la primera escritura. Un rechazo no llega después de un error de PostgreSQL, que deja la transacción inservible ([0003](./0003-idempotencia-de-las-escrituras.md)).
- **El stock es la excepción:** `recordStockLines` lo comprueba dentro de su bloqueo, cuando la venta, sus ítems y el contador ya están escritos. Su error (`InsufficientStockError` u otro `RuleError`) tiene que salir de la transacción y revertirla. Capturarlo dentro y seguir guardaría una venta sin descontar stock.
- Las comprobaciones previas dan el mensaje claro; si dos peticiones las pasan a la vez, decide el índice único. Su error se traduce por el nombre del índice, sin otra consulta.
- Los triggers de la base repiten las reglas del turno cerrado y en cierre. Un camino que olvide el bloqueo falla, no descuadra la caja.
