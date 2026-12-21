# Los días del negocio son los de Colombia

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#434, spec #424).
> **Aplica a:** `pos-system-client/src/lib/time.ts`, `lib/date-utils.ts` y el filtro de la lista de movimientos.

POS Ágil opera solo en Colombia: todas las tiendas usan `America/Bogota` como zona del negocio. El proceso puede correr en cualquier zona (en los contenedores es UTC), así que para decidir de qué día es una venta o una compra no sirven `Date#getHours`, `startOfDay` de date-fns ni `toISOString().slice(0, 10)`. Se usan los helpers de `time.ts`, que no dependen de `TZ`. La gráfica del reporte de movimientos agrupa por día de Colombia (`reports/inventory/movements/chart-data.ts`); el filtro de fechas de los reportes (`reports/components/report-range.ts`) también trabaja con días de Colombia, tanto en los períodos fijos como en «Desde» y «Hasta», y ningún período fijo termina después de hoy (#467). «Desde» y «Hasta» de la lista de movimientos también son días de Colombia (`movements/features/movement-date-filters.ts`, #699). Los rangos con los que abre cada reporte se arman en la zona del navegador. Los rangos de los reportes están en [0015](./0015-una-cifra-se-calcula-en-un-solo-lugar.md) y [0032](./0032-que-miden-los-reportes-de-clientes-e-inventario.md).

`businessDateTime` calcula el desfase dos veces: hace falta en zonas con horario de verano. Bogotá tiene desfase fijo.

## Lo que escribe la persona

Las fechas de los formularios de ventas y compras y del filtro de la lista de ventas son otra cosa: se leen en la zona del navegador (`date-utils.ts`). El texto `AAAA-MM-DD` se parte a mano porque `new Date('2025-10-13')` es la medianoche UTC, que en Colombia cae el día anterior.
