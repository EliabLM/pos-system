# El Excel de los reportes se arma en el servidor

> **Fecha:** 2026-12-20 · **Estado:** Aceptada en el grill de #605. Implementada en el servidor con #631 (`GET /reports/<familia>/<reporte>/export`); la app la consume desde #632 y la web desde #678 (spec #666), que reemplazó a [0039](./0039-los-reportes-se-exportan-en-el-navegador.md).
> **Aplica a:** `reports/` de la API, la exportación de la app y, más adelante, `pos-system-client/src/lib/export/`.

La app necesita exportar los mismos reportes que la web ([0066](./0066-la-web-y-la-app-tienen-las-mismas-funciones.md)). Hoy la web arma el Excel en el navegador con ExcelJS, y `POST /reports/exports` de la API solo registra la exportación en la Bitácora: no devuelve el archivo.

## Decisión

- **La API arma el archivo.** Cada reporte tiene su endpoint de exportación, con los mismos filtros que el reporte, que devuelve el `.xlsx` y deja el registro en la Bitácora en la misma operación.
- **La app lo descarga y abre el menú de compartir del teléfono** (WhatsApp, correo, Drive).
- Las columnas y encabezados de cada reporte se escriben una sola vez, en el servidor, con las reglas de [0039](./0039-los-reportes-se-exportan-en-el-navegador.md): ninguna columna sin encabezado y las mismas palabras de la pantalla.

## Opciones consideradas

- **Armarlo en el teléfono con ExcelJS:** descartada. Mete una librería pesada en la app y deja las columnas escritas dos veces, una por pantalla.
- **Mandar el Excel por correo:** descartada. Es más lento que compartirlo desde el teléfono y depende de un servicio de correo.

## Consecuencias

- La web y la app piden el mismo archivo al endpoint `/export` de cada reporte (la web desde #678, la app desde #632): las columnas y encabezados viven una sola vez, en `@pos/core/report-columns`, y quien las cambia ya no revisa dos lados. La web dejó de cargar `exceljs`.
- La API carga ExcelJS y las versiones que fija la raíz también la cubren.
- Cuentas por pagar (#772) usa el mismo mecanismo: `GET /accounts-payable/export` arma el archivo con el cálculo de la pantalla y registra `report.exported` con el código `payables.debts`, que no lleva rango de fechas.
- Préstamos (#837) usa el mismo mecanismo: `GET /loans/export` arma un archivo de dos hojas, «Préstamos» y «Movimientos», con las cifras de la pantalla y registra `report.exported` con el código `loans.list`, sin rango de fechas. El armado del libro acepta más de una hoja.
- Cuentas por cobrar (#905) usa el mismo mecanismo: `GET /accounts-receivable/export` arma el archivo con la carga de la pantalla y registra `report.exported` con el código `receivables.debts`. Es el único Excel que también descarga el administrador (`admin: true` en `EXCEL_REPORTS`): recibe solo su tienda y la Bitácora anota esa tienda como filtro. Esa tienda se impone en `exportReport` del núcleo y no en la ruta, y el armado del archivo recibe los filtros ya impuestos (#936).
