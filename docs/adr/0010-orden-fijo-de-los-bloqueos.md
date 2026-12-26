# Las escrituras bloquean siempre en el mismo orden

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada con las ventas, los abonos y los turnos; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** ventas, abonos, turnos, ventas pendientes, compras y stock en `packages/core/src/adapters/prisma/` (`sales.ts`, `sale-cancel.ts`, `sale-payments.ts`, `pending-sales.ts`, `shift-*.ts`, `purchases.ts`, `stock.ts`, `stock-movements.ts`, `removed-account.ts`, `expenses.ts`, `expense-categories.ts`, `supplier-payments.ts`, `supplier-payment-allocation.ts`, `payment-receipts.ts`, `loans.ts`, `loan-payments.ts`).

Dos personas venden, abonan, anulan y cierran turnos a la vez sobre las mismas filas. Cada operación bloquea las filas que va a cambiar o de cuyo estado depende, y todas lo hacen en el mismo orden, para que se esperen en lugar de bloquearse entre sí. El precio, el vendedor y el medio de pago se leen sin bloqueo. El orden es:

1. la persona que vende, anula, abre un turno o pidió la aprobación (`FOR KEY SHARE`);
2. la venta (`FOR UPDATE`);
3. los turnos: `FOR SHARE` quien escribe en ellos, `FOR UPDATE` el conteo, el cierre, los retiros y los ingresos. Si son varios, por id;
4. la venta pendiente de aprobación (`FOR UPDATE`);
5. el cliente de la venta (`FOR SHARE`);
6. el contador de ventas de la tienda;
7. los productos, por id (`FOR UPDATE`). Una venta los bloquea antes de insertar sus ítems.

Una compra se bloquea antes que sus productos al recibirla. Un pago a proveedor bloquea su compra (`FOR UPDATE`) antes de leer lo pagado, y cancelarla la bloquea antes de contar sus pagos: dos pagos a la vez no superan el saldo, y la cancelación ve los pagos definitivos. El medio de pago se lee antes, sin bloqueo, como en un gasto. Definir, cambiar o quitar el plan de pagos bloquea la compra (`FOR UPDATE`) antes de leer sus pagos y su plan. Un pago repartido entre las compras de un proveedor bloquea sus compras recibidas y saldos iniciales por id (`FOR UPDATE`, `ORDER BY id`) antes de leer pagos, rebajas y planes, y vuelve a calcular el reparto con lo definitivo: dos pagos repartidos a la vez se esperan, el segundo ve el saldo que dejó el primero y, si ya no le alcanza el saldo (422) o su reparto ya no es el de la vista previa (409), no guarda nada (#769). Como cada otra escritura de Cuentas por pagar bloquea una sola compra, ir por id no choca con ellas. Agregar o quitar el soporte de un pago bloquea las compras de ese pago antes de contar sus soportes: la suya y, si el pago salió de un pago repartido, las de los demás pagos del reparto, por id (`FOR UPDATE`, `ORDER BY id`). Después vuelve a leer el pago y sus soportes: dos fotos a la vez sobre un pago con dos no lo dejan con cuatro (máximo 3, #824), y una foto que llega mientras se borra el pago no se vincula. Quitar la saca de todas las partes del reparto: dos quitas a la vez se esperan, la segunda ya no la encuentra y la primera borra el archivo que nadie enlaza. Va en el mismo nivel que los pagos, sin tomar otras filas. Un gasto (`FOR UPDATE`) y su categoría de gasto (`FOR SHARE` quien registra o mueve un gasto, `FOR UPDATE` quien la renombra, desactiva o borra) son hojas aparte, en ese orden y sin tomar otras filas de esta lista ([0063](./0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)). Un préstamo es otra hoja: corregirlo o borrarlo lo bloquea (`FOR UPDATE`) antes de leerlo, y el medio de pago de su entrada se lee sin bloqueo, como en un gasto ([0073](./0073-un-prestamo-separa-capital-e-intereses.md)). Registrar, corregir o borrar un pago del préstamo lee antes el medio de pago, sin bloqueo, y después bloquea el préstamo (`FOR UPDATE`) antes de leer sus pagos y el pago que cambia: dos pagos a la vez se esperan, el segundo ve el capital que dejó el primero y nunca pasan del capital (#829). Borrar el préstamo lo bloquea antes de contar sus pagos: un pago que llega a la vez espera y recibe 404, o entra primero y el borrado responde 409. El pago no toma otras filas de esta lista. Una operación que no usa un nivel se lo salta, pero no vuelve atrás.

**Insertar un ítem también bloquea su producto.** La llave foránea toma `FOR KEY SHARE`, que choca con `FOR UPDATE`. Por eso:

- quien va a mover el stock bloquea los productos antes de insertar filas que los nombran;
- quien solo inserta ítems (crear una compra o enviar una venta para aprobación) los inserta por id de producto.

## Por qué

- **La persona primero.** Dar de baja la bloquea con `FOR UPDATE` ([0026](./0026-la-baja-conserva-el-historial.md)) y choca con `FOR KEY SHARE`: la baja espera a la venta o a la apertura de turno en curso, y la que llega después ve la cuenta dada de baja. La misma persona sí hace varias operaciones a la vez. Con `Idempotency-Key`, guardar la clave ya toma ese bloqueo por la llave foránea, antes que los demás de la lista.
- **Venta antes que turnos.** Un abono y una anulación de la misma venta se esperan, y los pagos que lee la anulación son los definitivos. Dos abonos a la vez tampoco cobran más que el saldo.
- **`FOR SHARE` en el turno.** Varias ventas entran a la vez en el mismo turno, pero el conteo espera a las que están escribiendo, y la que llega después ve el turno en cierre. Sin el bloqueo entraría dinero en un turno ya contado.
- **`FOR UPDATE` en los retiros e ingresos.** Dos retiros a la vez calcularían el efectivo esperado con el mismo estado viejo y dejarían la caja en negativo.
- **Turno antes que venta pendiente.** Es el orden del cierre, que bloquea el turno y luego cancela sus pendientes. La aprobación hace lo mismo.
- **El cliente después del turno y de la pendiente.** Desactivarlo lo actualiza, y ese cambio choca con `FOR SHARE`: la desactivación espera a la venta en curso, y la venta que llega después lo ve desactivado y se rechaza (#566). Varias ventas al mismo cliente no se esperan entre sí. Al cambiar el cliente de una venta en la web se bloquea antes su turno, porque el trigger de `sales` también lo bloquea al guardar.
- **Productos por id.** Dos operaciones con los mismos productos en distinto orden se bloquearían entre sí. `lockProducts` (`stock.ts`) los ordena en la consulta, y los ítems de ventas, ventas pendientes y compras se ordenan por producto antes de guardarlos.
- **Productos antes que ítems.** Dos tiendas tienen contadores distintos, así que dos ventas del mismo producto llegan juntas a los productos. Con los ítems ya insertados, cada una tendría el producto compartido y esperaría a la otra para bloquearlo, y PostgreSQL revertiría una (#444).

## Consecuencias

- Un abono y una anulación bloquean la venta antes de leer su estado y sus pagos: lo que comprueban es lo definitivo. La web ya no edita el estado de una venta a mano (#665).
- Lo que se leyó antes de un bloqueo se vuelve a leer después: pudo cambiar durante la espera. Los abonos y el borrado de un movimiento de stock lo hacen así.
- Las reglas de la venta, el turno y los pagos se comprueban antes de la primera escritura. Un rechazo no llega después de un error de PostgreSQL, que deja la transacción inservible ([0003](./0003-idempotencia-de-las-escrituras.md)). El cierre forzado guarda el conteo antes de exigir la nota de un descuadre ([0011](./0011-el-conteo-del-cierre-es-ciego.md)); si falta, la transacción lo deshace.
- **El stock es la excepción:** `recordStockLines` lo comprueba dentro de su bloqueo, cuando la venta, sus ítems y el contador ya están escritos. Su error (`InsufficientStockError` u otro `RuleError`) tiene que salir de la transacción y revertirla. Capturarlo dentro y seguir guardaría una venta sin descontar stock.
- Las comprobaciones previas dan el mensaje claro; si dos peticiones las pasan a la vez, decide el índice único. Su error se traduce por el nombre del índice, sin otra consulta.
- Los triggers de la base repiten las reglas del turno cerrado y en cierre. Un camino que olvide el bloqueo falla, no descuadra la caja.
