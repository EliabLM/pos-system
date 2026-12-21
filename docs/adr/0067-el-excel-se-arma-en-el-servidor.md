# El Excel de los reportes se arma en el servidor

> **Fecha:** 2026-12-20 · **Estado:** Aceptada en el grill de #605. Implementada en el servidor con #631 (`GET /reports/<familia>/<reporte>/export`); la app la consume desde #632, con los reportes de ventas; la web sigue con [0039](./0039-los-reportes-se-exportan-en-el-navegador.md) hasta que pase a la API en el spec #666, que la cambia a este endpoint.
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

- La web y la app arman el Excel en lugares distintos mientras la web no se cambie. Pasar la web al endpoint queda fuera de #605 y se hace en el spec #666; mientras tanto, quien cambie las columnas de un reporte revisa los dos lados.
- La API carga ExcelJS y las versiones que fija la raíz también la cubren.
