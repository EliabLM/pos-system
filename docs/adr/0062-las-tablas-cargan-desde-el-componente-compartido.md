# Las tablas cargan desde el componente compartido

> **Fecha:** 2026-12-13 · **Estado:** Aceptada e implementada (#478).
> **Aplica a:** `pos-system-client/src/components/ui/table.tsx` y todas las tablas de la web.

Cada tabla avisaba a su manera que estaba cargando: un texto, un giro propio, un esqueleto suelto o nada.

- **`Table` pide `loading` y `refreshing`, y `TableBody` pide `columns`.** Son obligatorios: una tabla nueva no compila sin decirlo.
- **Primera carga (`loading`):** filas de esqueleto bajo los encabezados, y «Cargando...» solo para el lector de pantalla.
- **Recarga con datos (`refreshing`):** los datos se quedan y arriba de la tabla corre una línea fina. No se anuncia, porque varias listas se vuelven a pedir solas cada pocos segundos ([0048](./0048-las-pantallas-que-otros-cambian-se-vuelven-a-pedir-solas.md)).
- **Cambiar un filtro es recargar, no cargar.** La consulta de una tabla con filtros usa `keepPreviousData`, así que las filas anteriores se ven hasta que llegan las nuevas. Ningún reporte deja exportar mientras no tenga los datos del filtro elegido: ni en la primera carga o sin `keepPreviousData` (no hay `data`), ni mientras se ven esas filas (`isPlaceholderData`), porque el archivo saldría con otro período. Recargar con el mismo filtro sí deja. Lo vigila `test/report-export-placeholder.test.mjs`. Los buscadores de la nueva venta y de los filtros no lo usan: mostrarían resultados de otra búsqueda.
- **Las tablas no usan `<table>` suelto ni indicadores propios.** Lo vigila `test/table-loading-guard.test.mjs`.

La tarjeta de ventas pendientes no muestra esqueleto: solo aparece cuando hay ventas pendientes, y antes de saberlo no hay tabla que anunciar.
