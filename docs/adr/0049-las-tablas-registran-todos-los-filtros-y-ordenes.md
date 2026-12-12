# Las tablas registran todas las funciones de filtro y de orden

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#434, spec #424).
> **Aplica a:** `pos-system-client/src/lib/table-features.ts` y las tablas que usan `features`.

react-table 9 solo ejecuta lo que se registra. Si falta una funcionalidad o una función, la tabla queda sin filtrar o sin ordenar **sin ningún error**.

`features` registra los registros completos `filterFns` y `sortFns`, no unas pocas funciones: las columnas no nombran ninguna y la tabla la elige según el tipo del valor. Recortar la lista para «dejar solo lo que se usa» rompe filtros y órdenes en silencio. `table-features.test.ts` comprueba filtrar y ordenar.
