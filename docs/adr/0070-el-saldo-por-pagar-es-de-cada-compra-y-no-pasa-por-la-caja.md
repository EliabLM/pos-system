# El saldo por pagar es de cada compra y no pasa por la caja

> **Fecha:** 2026-12-24 · **Estado:** Propuesta (spec #761).
> **Aplica a:** compras, proveedores, pagos a proveedores y el reporte Entradas y salidas de dinero.

Una compra guardaba su total y su estado, pero no si se había pagado. El propietario no sabía cuánto debía ni qué vencía, y el Flujo de caja no restaba la plata entregada a los proveedores. En el grill del 24-dic con Eliab se decidió dónde vive la deuda y cómo se paga.

## Decisión

- **La deuda es de cada compra y nace en la Recepción.** Su Saldo por pagar es el total menos sus pagos y sus rebajas; el del proveedor es la suma de los suyos. Se calcula, no se guarda.
- **Un saldo inicial se trata como una compra recibida, sin productos ni stock.** Sirve para seguir una deuda anterior a POS. Se guarda como una fila de `purchases` con `kind = 'OPENING_BALANCE'`, para que los pagos, el plan y el saldo salgan del mismo núcleo que una compra; la lista de Compras y las estadísticas del proveedor no lo cuentan (#767).
- **Un pago va siempre a una compra o a un saldo inicial.** El que se hace a un proveedor se reparte entre los suyos, primero lo que vence antes, y deja un pago en cada uno.
- **Solo paga el propietario, y el pago no toca la caja, el turno ni el arqueo**, igual que un gasto ([0063](./0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)). Si el efectivo salió del cajón, además se registra un Retiro, que no cuenta en el reporte.
- **El pago sí es una salida en el reporte del dinero del negocio**, en su fecha y aparte de los gastos. El reporte deja de llamarse Flujo de caja y pasa a ser Entradas y salidas de dinero, porque el nombre hacía pensar en la caja. Pérdidas y ganancias no cambia: la mercancía cuenta como costo de ventas al venderse.
- **Un pago mal anotado se edita o se borra en cualquier momento.** Editar valida solo los campos que cambian (el pago conserva su medio aunque ya esté inactivo) y borrar es lógico; los dos dejan su registro en la Bitácora y el saldo cambia de inmediato. Es lo que permite cancelar una compra pendiente que solo tenía un anticipo.
- **El plan de pagos guarda la regla, no las cuotas:** valor, frecuencia y primera fecha. Las cuotas y lo vencido se calculan en `@pos/core/payment-plan` a partir de la fecha de cada pago, nunca de cuándo se guardó el plan: los pagos con fecha anterior a la primera cuota bajan lo que reparten las cuotas, y los de ese día en adelante cubren cuotas, primero la más vieja. Así el resultado no depende del orden en que se anotan el plan y los pagos, y guardar el mismo plan otra vez no escribe nada ni deja registro en la Bitácora. Se descartó guardar el momento en que se definió el plan: volver a guardarlo dejaba vencida una cuota ya pagada, y una deuda anotada antes del plan salía vencida (#765).
- **Las compras recibidas antes de este cambio quedan sin datos de pago** y no suman a lo que se debe. El propietario activa las que todavía debe con «Todavía la debo», y lo deshace mientras no tengan pagos; solo se deshace una compra marcada (#767).

## Opciones consideradas

- **Cuenta corriente por proveedor**, con pagos que bajan un total: descartada. No permite saber qué compra está vencida, y las ventas a crédito ya llevan el saldo por venta ([0012](./0012-el-credito-es-estado-de-la-venta.md)).
- **Registrar el pago como un gasto:** descartada. La mercancía se restaría dos veces de la ganancia: como gasto y como costo de ventas.
- **Registrar el pago en el turno:** descartada. Muchos pagos no salen de la caja, y descuadraría el arqueo de quien no los hizo.
- **Guardar cada cuota como una fila:** descartada. Habría que rehacerlas con cada pago parcial, adelantado, corregido o renegociado.
- **Dar por debidas, o por pagadas con un pago creado, las compras anteriores:** descartada. Las dos inventan datos.
- **Una tabla propia para los saldos iniciales**, con `opening_balance_id` en los pagos: descartada en #767. Había que copiar el plan, el bloqueo, las rutas de pagos y el cálculo del saldo, y cada pantalla de proveedor (#768, #769) tendría que juntar dos listas.

## Consecuencias

- El asistente solo consulta las cuentas por pagar (alcance Consultar, solo propietario) con las cifras de la pantalla y, al recibir una compra, avisa cuánto queda debiendo; no registra pagos ni planes (#774).
- Si el propietario paga con efectivo del cajón y no registra el Retiro, el arqueo da faltante.
- Al filtrar el reporte por tienda no entran los pagos a proveedores, porque una compra no tiene tienda. Una nota lo dice.
- Hasta que existan las deudas del negocio (#571), un pago hecho con plata prestada sale como salida sin la entrada del préstamo.
- Los pagos con fecha pasada cambian el reporte de ese periodo.
