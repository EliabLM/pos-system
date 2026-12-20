# El stock es una cadena de movimientos y solo se deshace el último

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #28, #66, #230, #352 y #353; escrita aquí en la limpieza de comentarios (#427 y #431, spec #424).
> **Aplica a:** `stock.ts`, `stock-movements.ts` y `purchases.ts` en `packages/core/src/adapters/prisma/`, y el formulario de movimientos de la web.

Cada movimiento guarda el stock que había y el que dejó, así que los de un producto forman una cadena y el último explica el stock actual. Borrar uno del medio la rompería: un error anterior se corrige con un Ajuste.

## Decisión

- Solo se borra el último movimiento de un producto y solo si lo hizo una persona. Los de una venta, su anulación, una compra o la Entrada automática no se borran: el stock dejaría de coincidir con ellos.
- Un movimiento del sistema lleva en `reference` el id de su venta o compra. Uno hecho a mano lleva texto libre o nada. Así se distinguen; un caso de uso nuevo que mueva stock debe guardar ahí el id de su registro y sumarse a `lockedBySource`.
- **La hora se toma después de bloquear los productos** (`movementTimes`), no con el `now()` de PostgreSQL, que es el inicio de la transacción: un movimiento que esperó el bloqueo parecería anterior al que lo hizo esperar. Si un producto se repite en el lote, cada línea suma un milisegundo. `LAST_MOVEMENT_FIRST` depende de esto.
- `recordStockLines` usa un número fijo de consultas, sin importar cuántas líneas tenga el lote. Un lote hecho a mano escribe además una fila de auditoría por movimiento. Antes de escribir calcula el resultado línea por línea: una Salida necesita el stock que queda en ese punto.
- Un Ajuste puede dejar el stock en 0, porque fija lo contado; una Entrada y una Salida mueven al menos 1 (#51). El núcleo lo comprueba, y la web lo repite en su server action y en su formulario.
- `MAX_STOCK` es el máximo de la columna (`int4`). Se comprueba antes de escribir para que sea un mensaje y no un error de la base.

## Consecuencias

- Después de crear el producto con su stock inicial, solo `recordStockLines` y los movimientos a mano, al hacerlos o al borrarlos, escriben `current_stock`. Una Entrada y una Salida suman o restan; un Ajuste fija lo contado.
- Solo un movimiento hecho a mano escribe `stock.adjusted` en la auditoría, también cuando se borra. Lo que mueve una venta o una compra lo audita su propio caso de uso.
- Los ítems de una compra se crean con un milisegundo de diferencia. Con la misma hora quedarían ordenados por su id, que es aleatorio, y no en el orden en que se pidieron.
- El stock es de la organización. Una compra no es de ninguna tienda y sus entradas van con `storeId` vacío.
- Recibir una compra cambia el costo del producto al costo promedio ([0064](./0064-el-costo-es-el-promedio-y-cada-venta-congela-el-suyo.md)); los movimientos a mano no lo tocan. Una recibida no se cancela: se deshace con una Salida o un Ajuste, que no revierten el costo.
