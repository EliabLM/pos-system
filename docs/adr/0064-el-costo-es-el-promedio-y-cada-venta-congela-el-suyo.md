# El costo es el promedio ponderado y cada venta congela el suyo

> **Fecha:** 2026-12-19 · **Estado:** Propuesta. Se implementa en #597 y #598 (spec #595).
> **Aplica a:** la recepción de compras y la venta en el núcleo, y toda consulta de costo de ventas o rentabilidad.

Recibir una compra sumaba el stock pero no cambiaba el costo del producto, y los reportes calculaban el costo de ventas con el costo que el producto tiene hoy (cantidad × costo actual). Por eso, la ganancia salía con un costo viejo y, cada vez que alguien editaba el costo, cambiaban las cifras de meses pasados. En el grill del 19-dic con Eliab se decidió cómo se mueve el costo y cómo se guarda en la venta.

## Decisión

- **Al recibir una compra, el costo de cada producto pasa a ser el promedio ponderado** entre lo que había y lo que llega: (stock × costo + cantidad × costo de la línea) / stock nuevo, con 2 decimales. Con stock 0, queda el costo de la línea. Dos líneas del mismo producto se promedian en orden.
- **Cada línea de venta guarda su costo unitario**, tomado en la misma transacción en que la venta queda hecha. El costo de ventas y la rentabilidad leen ese costo, no el del producto. Las ventas anteriores a este cambio tomaron una sola vez el costo que tenía su producto al migrar.
- **Solo la Recepción mueve el costo sola.** La Entrada, la Salida, el Ajuste y la anulación no lo tocan, y deshacer una compra recibida no lo revierte. El propietario puede seguir editándolo a mano, y el siguiente promedio parte de ese valor.
- Cada cambio de costo por una recepción queda en la Auditoría con el costo anterior y el nuevo ([0019](./0019-la-auditoria-va-en-la-misma-transaccion.md)).

## Opciones consideradas

- **Último costo:** descartada. Una compra cara encarecería de golpe las unidades que ya estaban en bodega a otro precio.
- **Seguir calculando el costo de ventas con el costo actual del producto:** descartada. Cualquier cambio de costo reescribe la ganancia de periodos cerrados.
- **Revertir el promedio al deshacer una compra:** descartada. Hacerlo de forma exacta exige rehacer toda la historia del producto, y la edición manual cubre el caso.
- **PEPS o costo por lote:** descartada por ahora. Exige rastrear lotes, y un negocio pequeño no lo necesita.

## Consecuencias

- Valorización del inventario sigue usando el costo del producto, que ahora es el promedio. La columna se llama «Costo promedio».
- El costo de las ventas viejas es aproximado: es el costo que el producto tenía el día de la migración.
- El costo sigue siendo de toda la organización, como el stock, y no de cada tienda.
