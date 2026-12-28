# El saldo inicial de un cliente no es una venta, pero sus abonos sí pasan por la caja

> **Fecha:** 2026-12-27 · **Estado:** Propuesta (spec #893).
> **Aplica a:** Cuentas por cobrar, abonos, arqueo y cierre del turno, Entradas y salidas de dinero, y el Aviso de vencimientos.

Los clientes que ya debían antes de usar POS seguían en un cuaderno, y Cuentas por cobrar mostraría menos de lo que de verdad deben. En el grill del 27-dic con Eliab se decidió anotarlos, y que un cliente pueda pagar varias ventas con una sola entrega.

## Decisión

- **El saldo inicial de un cliente se guarda aparte de las ventas**, con cliente, tienda, monto y fecha de vencimiento. No entra en los reportes de ventas, el stock ni la ganancia.
- **Lleva tienda** porque de ella depende qué administrador lo ve y lo cobra. Solo el propietario lo crea, lo edita o lo borra.
- **Sus abonos son abonos.** Un abono pertenece a una venta o a un saldo inicial, nunca a los dos ni a ninguno, y entra en el turno abierto de quien lo registra.
- **El abono repartido deja un abono en cada venta o saldo inicial**, primero lo que vence antes. No hay cuenta corriente del cliente: el saldo sigue siendo de cada venta ([0012](./0012-el-credito-es-estado-de-la-venta.md)).

## Opciones consideradas

- **Guardarlo como una venta de otro tipo**, como el saldo inicial de un proveedor es una compra ([0070](./0070-el-saldo-por-pagar-es-de-cada-compra-y-no-pasa-por-la-caja.md)): descartada. Una venta exige turno, vendedor y número, y habría que excluirla en cada reporte de ventas. Olvidar uno inflaría los ingresos.
- **Registrar sus cobros como un Ingreso de efectivo:** descartada. No sirve para transferencias, no baja el saldo del cliente y no sale en Entradas y salidas de dinero.
- **Cuenta corriente por cliente:** descartada. No permite saber qué venta está vencida.

## Consecuencias

- Todo cálculo que llega a un abono a través de su venta tiene que incluir también los de saldos iniciales: efectivo esperado, historial y cierre del turno, Entradas y salidas de dinero y cobros por medio de pago (el reporte y la caja del día del Panel). Si uno se olvida, la caja descuadra. Los que son de ventas (ventas, vendedores, productos, Pérdidas y ganancias, el saldo de `/customers/{id}/balance`) los dejan fuera, y con el filtro de vendedor también salen, porque un saldo inicial no tiene vendedor (#901).
- Un saldo inicial con abonos ya no se edita ni se borra: cambiarle el monto o el cliente dejaría abonos de más o en otra cuenta.
- Un abono repartido bloquea las ventas por id, luego los saldos iniciales por id y al final el turno ([0010](./0010-orden-fijo-de-los-bloqueos.md)).
- Un cliente con saldos iniciales se desactiva, pero no se borra.
