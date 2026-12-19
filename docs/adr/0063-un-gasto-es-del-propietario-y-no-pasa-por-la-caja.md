# Un gasto es del propietario y no pasa por la caja

> **Fecha:** 2026-12-19 · **Estado:** Aceptada. Implementada en #579 (spec #573).
> **Aplica a:** `expenses.ts` del núcleo, `expenses/` de la API, `actions/expense/` y la pantalla Gastos de la web.

Los reportes financieros no descontaban nada de lo que el negocio paga por operar: POS no tenía dónde anotarlo. Lo más parecido era el Retiro, que saca efectivo de la caja durante un turno y lo hace su responsable, pero llevar plata a la caja fuerte no es un gasto. En el grill del 19-dic con Eliab se decidió que los gastos los paga y los anota el propietario, nunca un administrador.

## Decisión

- **Un gasto es de la organización y solo lo maneja el propietario** (`assertOwner`). Un administrador no lo ve ni lo registra: la API le responde 403 y la web no le muestra el menú.
- **No pasa por la caja ni por un turno.** No tiene `shiftId` ni `cashRegisterId`, no exige un turno abierto y no cambia el efectivo esperado de ningún arqueo.
- **La tienda es opcional.** Sin ella, el gasto es de todo el negocio (la contadora, el software); con ella, esa tienda carga con él.
- **La fecha es un día de Colombia, sin hora** (`expense_date` es `date`). Viene en hoy y puede ser pasada, nunca futura según la hora de Colombia ([0050](./0050-los-dias-del-negocio-son-los-de-colombia.md)): un gasto se anota cuando se paga.
- **El medio de pago es uno activo de la organización y nunca de tipo crédito.** Un gasto fiado es una cuenta por pagar, que es otro spec (#570).
- **La categoría es una categoría de gasto activa**, no la de productos. Cada organización empieza con Arriendo, Servicios públicos, Nómina, Transporte, Publicidad, Mantenimiento y Otros: las nuevas al crearse y las que ya existían por la migración que creó las tablas. Su nombre es único entre las no borradas de la organización.
- **El monto es un `Decimal(12,2)` mayor que cero**, como el resto del dinero; el núcleo rechaza más de dos decimales y la base, un monto de cero o menos.
- **Registrar un gasto escribe en la Auditoría en la misma transacción** (`expense.created`, [0019](./0019-la-auditoria-va-en-la-misma-transaccion.md)), y en la API exige `Idempotency-Key` ([0003](./0003-idempotencia-de-las-escrituras.md)): repetirlo crearía otro gasto, no choca con nada.
- **Un gasto se borra con borrado lógico** (`is_deleted`, la acción llega en #574): deja de contar en la lista y en los reportes, y el registro queda.

## Opciones consideradas

- **Registrarlo como un movimiento del turno**, como el Retiro: descartada. Ataría el gasto a una caja abierta y a su responsable, cuando lo paga el propietario con plata que muchas veces no sale de la caja (una transferencia, la tarjeta), y descuadraría el arqueo de quien no lo hizo.
- **Usar las categorías de productos**: descartada. Mezclaría «Arriendo» con «Bebidas» en los filtros y reportes de ventas.
- **Guardar la fecha como `timestamptz`**, como las compras: descartada. El propietario escoge un día, no una hora, y con un `date` el día de Colombia no depende de la zona del proceso.

## Consecuencias

- Los gastos no cuentan en el turno, el arqueo, el Panel ni la rentabilidad por producto.
- Pérdidas y ganancias y Flujo de caja los leen por la fecha del gasto (#577, #578).
- Las tres llaves compuestas nuevas de `expenses` (categoría, medio de pago y tienda) suben a 27 las que comprueba `rls-ci.sql`.
