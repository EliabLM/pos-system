# Los reportes de la web se exportan en el navegador

> **Fecha:** 2026-12-12 · **Estado:** Reemplazada por [0067](./0067-el-excel-se-arma-en-el-servidor.md) cuando la web pase a la API (spec #666); hasta entonces sigue vigente. Antes: aceptada para la web. Implementada en #285; escrita aquí en la limpieza de comentarios (#430, spec #424). La app y, más adelante, la web exportan desde el servidor: [0067](./0067-el-excel-se-arma-en-el-servidor.md).
> **Aplica a:** `pos-system-client/src/lib/export/` y `pos-system-client/src/app/dashboard/reports/`.

La página ya tiene los datos del reporte, así que el archivo se arma en el navegador a partir de ellos.

## Excel

- ExcelJS se carga con `import()` al exportar, para que no entre en el paquete principal de la web.
- Cada reporte tiene su juego de columnas en `report-columns.ts` del núcleo (`@pos/core/report-columns`, #630), que comparten la web y la API. Una columna sin encabezado hace fallar la exportación: una clave técnica no puede llegar al archivo.
- Los encabezados siguen las palabras de la tabla en pantalla; en los reportes sin tabla, las de sus listas y gráficas. No todas las columnas del archivo están en la pantalla.

## PDF

Los reportes no se exportan a PDF ([#465](https://github.com/EliabLM/pos-system/issues/465)). El botón capturaba la pantalla con `html2canvas`, que no lee colores `oklch`, el formato de las variables del tema, y estaba deshabilitado. Se quitó con sus dependencias: la exportación es la de Excel.

## Versiones que fija la raíz

`package.json` de la raíz cambia versiones de dependencias de ExcelJS (`pnpm.overrides`). La web solo escribe libros en memoria, pero `export.test.ts` también ejercita lo que no usa, para cubrir esos cambios:

- El escritor y el lector en flujo, que son los que cargan `archiver` y `unzipper`.
- El formato condicional de barras de datos, porque ExcelJS solo llama a `uuid` en el formato condicional.

Esas pruebas parecen probar código ajeno. No se borran mientras existan los cambios de versión.
