# El administrador vende al precio de lista

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #27, #325 y #335; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `checkSale` y `recordSale` en `packages/core/src/adapters/prisma/sales.ts`, y las entradas que registran ventas.

Solo el propietario cambia el precio de una línea. El administrador puede enviar el precio que vio, y si no es el de lista la venta se rechaza con «el precio cambió»: casi siempre significa que el propietario lo editó mientras se armaba la venta, y la persona tiene que volver a mirarlo antes de cobrar. Cambiarlo en silencio cobraría un total distinto del que vio el cliente.

Todo precio distinto del de lista queda en la auditoría, también si es mayor: `sale.discount_applied` para las líneas por debajo y `sale.price_raised` para las de por encima, una fila por cada caso.

## Consecuencias

- Una entrada que no muestra precios puede omitirlo: se usa el de lista.
- Al aprobar una venta sin stock no se compara con el precio de lista ([0013](./0013-aprobar-una-venta-sin-stock.md)).
