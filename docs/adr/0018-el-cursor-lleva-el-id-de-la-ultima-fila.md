# El cursor de una lista por fecha lleva el id de la última fila

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #309, #322, #326, #352 y #353; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `listShifts`, `listSales`, `findSales`, `listPendingSales`, `listPurchases`, `listCustomerPurchases`, `listSupplierPurchases`, `listStockMovements` y `listAuditLogs` en `packages/core/src/adapters/prisma/`.

Una fecha de PostgreSQL tiene microsegundos y una de JavaScript, milisegundos. Si el cursor llevara la fecha, dos filas del mismo milisegundo se repetirían o se perderían entre páginas. Por eso lleva solo el id: PostgreSQL busca esa fila y compara con toda su precisión. El id también desempata el orden, así que cada fila tiene un solo lugar.

## Consecuencias

- La fila del cursor se busca antes, dentro de lo que el actor puede leer. Con un id ajeno se paginaría desde una fila de otra tienda u organización; responde que el cursor no es válido.
- Esa fila puede no cumplir ya los filtros: una venta a crédito que se pagó entre dos páginas. Un `skip: 1` se saltaría entonces una fila buena, así que se piden dos filas de más y la del cursor se quita solo si volvió. Los turnos usan `skip: 1` porque sus filtros (día de apertura y caja) no cambian, y también el historial de un proveedor, porque una compra no cambia de proveedor.
- Una lista por nombre, como clientes, lleva en el cursor los campos del orden más el id. Ahí no hay fechas que pierdan precisión.
