# Toda venta pertenece a un turno y un turno cerrado es inmutable

> **Aplica a:** ventas, abonos y turnos en `packages/core/src` (adaptadores de Prisma) y las pantallas de caja de la web y la app.

Para que el arqueo de cada caja sea confiable, toda venta se registra dentro de un turno abierto, y un turno cerrado no se reabre ni se modifica. Cualquier corrección posterior (anular una venta de un turno cerrado, vender después del cierre) se registra en un turno abierto: una devolución en el turno donde se entrega el dinero, o un turno nuevo y corto para la venta tardía.

## Opciones consideradas

- **Reabrir el turno cerrado para corregirlo**: descartada, porque el propietario puede haber revisado ya ese arqueo y un cierre que cambia después deja de ser confiable.
- **Permitir ventas sin turno ("fuera de turno") que se cuelgan del siguiente**: descartada, porque ese efectivo queda en la caja sin responsable y aparece como una diferencia inexplicable en la siguiente apertura.

## Consecuencias

- Vender fuera de horario obliga a abrir y cerrar un turno corto. La apertura muestra lo contado en el último cierre de esa caja como referencia, y la base es lo que la persona cuenta ([0011](./0011-el-conteo-del-cierre-es-ciego.md)).
- Una venta anulada después del cierre sigue contando en el reporte de ese turno, marcada como anulada tras el cierre. La devolución aparece en el turno que entregó el dinero y solo nace de anular una venta.
- Anular una venta de un turno cerrado exige un turno abierto aunque no haya efectivo que devolver.
- Sobre una venta de un turno cerrado, el trigger `sales_shift_must_be_open` acepta solo dos cambios, cada uno en un único `UPDATE`: pasar a anulada, y cambiar entre `PAID`, `PENDING` y `OVERDUE` con su fecha de pago. El segundo es el que deja saldar una venta a crédito con un abono hecho en otro turno: sin él, los abonos fallan.
- Un retiro o un ingreso no se edita ni se borra. Un error se corrige con el movimiento contrario y su motivo. Solo los registra el responsable del turno: ni siquiera el propietario lo hace en el de otra persona.
- Una caja se desactiva, nunca se borra, y no cambia de tienda: sus turnos dependen de ella. Por eso el núcleo no tiene una función para borrarla.
- Un administrador solo anula ventas de su propio turno mientras está abierto, y solo corrige o borra abonos de su propio turno y de ventas de su tienda. La web muestra esos botones a los dos roles: el límite lo pone el núcleo.
- En la web, la venta nueva, completa o rápida, arranca en la tienda del turno abierto del propietario, y sin turno o para un administrador en la tienda asignada (`useSaleStore`, #180 y #205).
