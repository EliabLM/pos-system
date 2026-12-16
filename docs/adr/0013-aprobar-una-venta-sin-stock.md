# Aprobar una venta sin stock la registra a nombre de quien la pidió

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #326, #327, #328 y #329; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `pending-sales.ts`, `stock.ts` y `recordSale` de `sales.ts` en `packages/core/src/adapters/prisma/`.

Un administrador al que no le alcanza el stock no pierde la venta: la envía al propietario (glosario, Venta pendiente de aprobación). Al aprobarla, la venta sigue siendo de quien la pidió y entra en su turno.

## Decisión

- Mientras espera no tiene número, no mueve stock y no cuenta en el efectivo. Pasa todas las reglas de una venta menos la del stock.
- Al aprobar se registra completa, con la fecha de ese momento, en el turno de quien la pidió, que debe seguir abierto. El cliente debe seguir activo (#566): si lo desactivaron mientras esperaba, la venta solo se puede rechazar o retirar. La cuenta de quien la pidió no puede estar dada de baja ([0026](./0026-la-baja-conserva-el-historial.md)). **Los precios y los pagos propuestos no se vuelven a comprobar**: el propietario aprueba lo que ve.
- La Entrada automática cubre solo lo que falta con el stock de ese momento, calculado con los productos bloqueados. El stock nunca queda negativo. Si ya alcanza, no hay entrada.
- El propietario al que le falta stock aprueba en el acto (`createSaleApprovingShortages`). Queda el mismo registro que si la venta hubiera pasado por la bandeja, con él como quien pide y quien aprueba, y el mismo evento de aprobación (`sale.approval_approved`). No hay `sale.approval_requested`, porque nadie la envió. Si el stock alcanza, es una venta normal.
- Cerrar el turno cancela sus pendientes: después no habría turno abierto donde registrarlas.

## Consecuencias

- `recordSale` recibe como actor a quien vende, que puede no ser quien llama. Ese actor va **sin canal**: el canal es del propietario que aprueba y no debe quedar en filas a nombre de otra persona (#402). La fila de la aprobación sí lleva el del propietario.
- La entrada se reconoce por su motivo fijo (`AUTOMATIC_ENTRY_REASON`) y no se edita ni se borra. Nadie puede escribir ese motivo a mano, ni con otras mayúsculas, espacios o forma de los acentos.
- `stockShortages` solo informa, sin bloquear. Quien decide es `recordStockLines`, dentro de su bloqueo.
