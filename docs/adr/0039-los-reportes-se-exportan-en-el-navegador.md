# Los reportes de la web se exportan en el navegador

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #285; escrita aquí en la limpieza de comentarios (#430, spec #424).
> **Aplica a:** `pos-system-client/src/lib/export/` y `pos-system-client/src/app/dashboard/reports/`.

La página ya tiene los datos del reporte, así que el archivo se arma en el navegador a partir de ellos.

## Excel

- ExcelJS se carga con `import()` al exportar, para que no entre en el paquete principal de la web. `jspdf` y `html2canvas` también se cargan con `import()`.
- Cada reporte tiene su juego de columnas en `report-columns.ts`. Una columna sin encabezado hace fallar la exportación: una clave técnica no puede llegar al archivo.
- Los encabezados siguen las palabras de la tabla en pantalla; en los reportes sin tabla, las de sus listas y gráficas. No todas las columnas del archivo están en la pantalla.

## PDF

- El PDF es una captura de la pantalla con `html2canvas`. Esa librería no lee colores `oklch`, el formato de las variables del tema. El botón de los reportes está deshabilitado ([#465](https://github.com/EliabLM/pos-system/issues/465)).
- Las series y porciones de las gráficas de los reportes usan colores fijos (HSL o hexadecimales), no variables del tema. La excepción es el color de la serie en la leyenda de las barras de segmentos de clientes.

## Versiones que fija la raíz

`package.json` de la raíz cambia versiones de dependencias de ExcelJS (`pnpm.overrides`). La web solo escribe libros en memoria, pero `export.test.ts` también ejercita lo que no usa, para cubrir esos cambios:

- El escritor y el lector en flujo, que son los que cargan `archiver` y `unzipper`.
- El formato condicional de barras de datos, porque ExcelJS solo llama a `uuid` en el formato condicional.

Esas pruebas parecen probar código ajeno. No se borran mientras existan los cambios de versión.
