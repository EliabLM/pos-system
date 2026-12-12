# Qué miden los reportes de clientes y de inventario

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #360 y #361 (la rotación cambió en #450); escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `customer-reports.ts` e `inventory-reports.ts` en `packages/core/src/adapters/prisma/`, y las pantallas y rutas que los muestran.

La web y la API llaman a las mismas funciones para dar los mismos números. Varias cifras se pueden calcular de otra forma; estas son las definiciones elegidas.

## Clientes

- Cuentan los clientes sin borrar y sus ventas. Una venta sin cliente, o de uno borrado, no está en ninguno de estos reportes: por eso sus totales pueden ser menores que los de ventas.
- El filtro de tienda recorta las ventas, no los clientes: son de la organización, y el total no cambia al elegir tienda.
- «Activo» en retención es haber comprado hace 30 días o menos **contando desde hoy**, pero solo con las compras del rango. Un rango que terminó hace meses no tiene clientes activos. Los grupos de actividad se calculan igual.
- Los días desde la última compra se cuentan entre días de Colombia, no en bloques de 24 horas: quien compró ayer lleva 1 día, y una venta con fecha futura cuenta como 0. Con ellos se arman los grupos y se cuentan los activos.
- «Nuevo» significa tres cosas: en el resumen, registrado en el rango; en retención, con una sola compra en el rango; en los grupos de actividad, «Nuevos (sin compras)» son los que no compraron en el rango, aunque sean clientes viejos.
- Los días entre compras son el promedio de todos los intervalos. Se calculan sin leer cada venta: los intervalos de un cliente suman su última compra menos la primera.
- Los segmentos van por gasto: 10 % VIP, 20 % Premium, 40 % Regular y el resto Ocasional. Los tres primeros intentan tener al menos un cliente, así que con muy pocos clientes los últimos quedan vacíos.
- Las cohortes leen toda la historia, no un rango, y muestran las 12 más recientes.
- Los días de la última compra que muestra cada grupo son el promedio de los de sus clientes, redondeado al entero. Un grupo sin clientes, y el de quienes no compraron, no tienen días.

## Inventario

- Estado y valoración son el stock **de hoy** al costo de hoy, de los productos activos. No hay foto de una fecha pasada, así que sus pantallas no ofrecen un período y dicen que las cifras son del stock de hoy.
- La rotación divide lo vendido en el rango entre el inventario promedio y la lleva a un año. El promedio es la mitad de la suma del stock al empezar y al terminar el rango, no el de hoy. Lo que pasó entre esos dos momentos no lo cambia.
- Ese stock sale de los movimientos ([ADR 0014](./0014-el-stock-es-una-cadena-de-movimientos.md)): en un instante es el que dejó el último movimiento anterior; si no hay ninguno, el que encontró el primero posterior, y sin movimientos, el stock de hoy.
- Si un producto empieza y termina el rango sin stock y aun así vendió, el promedio es la mitad de lo vendido, para que no salga como producto sin movimiento.
- Lo vendido va por la fecha de la venta y los movimientos por la fecha en que se registraron: una venta registrada con fecha anterior cuenta como vendida ese día, pero el stock bajó cuando se registró.
- En los movimientos, el resumen cuenta todos los del rango y el detalle solo los 1.000 más recientes.
- La cantidad de un Ajuste es el stock que quedó, no la diferencia. El total de ajustes suma esas cantidades.

## Los días

Un `AAAA-MM-DD` es ese día de negocio tal como está escrito. Un instante se convierte al día de Colombia en que ocurrió (`toBusinessDay`). Pasar una fecha por `new Date()` antes la correría un día.
