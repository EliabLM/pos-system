# El crédito es el estado de la venta, no un pago

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #120, #177, #184, #198, #323, #366 y #448; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `sales.ts`, `sale-payments.ts`, `sale-queries.ts`, `customer-balance.ts`, `sales-day.ts` y `report-queries.ts` en `packages/core/src/adapters/prisma/`, y las pantallas que muestran saldos.

Hubo un medio de pago Crédito: una venta fiada se guardaba con un pago por el total, y al abonarla el dinero se contaba dos veces. Ahora el crédito es el estado `PENDING` de la venta, y un pago es solo dinero que entró.

## Cómo se lee lo que ya estaba

- Los pagos viejos con el medio Crédito siguen en la base, pero son la deuda, no un cobro: no cuentan en el saldo, en lo cobrado ni en los reportes de ventas y financieros (`COLLECTED_PAYMENT` y el mismo filtro en `report-queries.ts`). El reporte de cierre de un turno sí los muestra entre sus medios de pago, y el detalle de la venta en la web los lista. Tampoco se editan ni se registran nuevos.
- El estado `OVERDUE` es de antes. Se lee como una venta a crédito y nadie necesita ponerlo.

## Reglas

- **Vencida se calcula, no se guarda.** Es una venta a crédito con total mayor que 0 cuya fecha de vencimiento es un día de negocio pasado. La regla está dos veces, como filtro de la base (`overdueWhere`) y sobre una venta leída (`isOverdue`): **se cambian juntas**. El filtro se apoya en el estado porque Prisma no compara un total con una suma de pagos.
- **Una venta a crédito debe algo.** La que se cobra completa, al crearla o con un abono, queda `PAID`. Si se corrige o borra un abono vuelve a `PENDING`. Un estado puesto a mano desde la web tiene que coincidir con lo cobrado. La excepción es una de total 0, que se guarda `PENDING` sin deber nada y por eso nunca vence.
- **Una venta a crédito nueva exige cliente** (spec #882, propuesta), también la que se envía a aprobación o se registra desde un asistente. Las anteriores sin cliente se conservan y reciben abonos; la que esperaba aprobación pide el cliente al aprobarla.
- **La fecha de vencimiento se conserva al pagarla.** Así se reconocen las ventas que fueron a crédito.
- **Corregir o borrar un abono no deja saldo en una venta sin fecha de vencimiento**, porque nunca vencería. Esa venta se anula. Crear una venta a crédito también exige la fecha. La web ya no edita la venta a mano (#665): una venta pasa a pagada solo con sus abonos y se anula con Anular. Después de cerrado el turno, el trigger `sales_shift_must_be_open` solo deja cambiar el estado y la fecha de pago, o anular ([ADR 0001](0001-turno-cerrado-inmutable.md)).
- **Una venta anulada no cambia de estado.** Su stock y su dinero ya se devolvieron, y reactivarla no los volvería a tomar.
- **En los reportes, el dinero cuenta el día en que se pagó**, no el de la venta. La excepción son los totales del asistente (`getSalesTotals`), que dicen cuánto se ha cobrado de las ventas del rango, sea cual sea la fecha del pago. Una venta registrada con un día pasado se cobró ese día, y sus pagos llevan esa fecha.
- **Un cliente desactivado paga lo que debe, pero no compra más.** No se le registra una venta, pagada ni a crédito, ni se le pasa la de otro cliente. Las ventas que ya tenía se editan sin quitarlo, se anulan y reciben abonos (#566).
- **Un abono entra en el turno de quien lo registra**, aunque la venta sea de otro. La base exige turno para todo medio de pago, no solo el efectivo. Nadie corrige el abono del turno de otra persona, salvo el propietario: cambiaría un arqueo ajeno.
