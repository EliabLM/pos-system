# Cada cifra de ventas se calcula en un solo lugar

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #28, #124, #177, #184, #359, #360 y #362; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `report-queries.ts`, `sales-reports.ts`, `financial-reports.ts`, `dashboard.ts`, `sales-day.ts`, `sale-queries.ts` y `purchases.ts` en `packages/core/src/adapters/prisma/`.

La web, la API, el dashboard y el asistente muestran las mismas ventas. Si cada uno hiciera su consulta, dos pantallas darían totales distintos. Las consultas compartidas viven en `report-queries.ts`. De ahí sacan sus cifras de ventas los reportes de ventas, los financieros y el dashboard; por su cuenta solo leen el catálogo (nombres, stock y costo). Los reportes de clientes hacen además consultas propias con el mismo filtro (`saleWhere`).

**Excepción:** `getSalesTotals` (`sales-day.ts`), que usan los totales de ventas del asistente, hace su propia consulta con las reglas de lectura de ventas (`saleScope` y `COLLECTED_PAYMENT`). Suma los pagos de las ventas del rango sin mirar la fecha del pago, para que cobrado más saldo dé el total vendido. Por eso su cobrado puede no coincidir con el de un reporte.

## Qué cuenta

- Cuentan las ventas no borradas ni anuladas. **Las que son a crédito sí cuentan**: son ventas reales que falta cobrar.
- En los reportes y el dashboard, lo cobrado va por la fecha del pago y sin el medio Crédito ([0012](./0012-el-credito-es-estado-de-la-venta.md)). Lo vendido va por la fecha de la venta.
- El costo es el **actual** del producto por las unidades vendidas. Cambiar el costo cambia el margen de ventas pasadas; el costo al recibir compras está por decidir en #344.
- Un producto, una categoría o un medio de pago que se borró después sigue contando: su dinero entró.
- Los rangos son días de negocio completos de Colombia, que está en UTC-5 todo el año.

## Consecuencias

- **La web no convierte a `Date` los días que filtran reportes, dashboard y turnos** (`businessDateInput`). Una fecha sola (`YYYY-MM-DD`) es ese día de Colombia; convertida sería la medianoche UTC, que en Bogotá es el día anterior.
- Las funciones de `report-queries.ts` no autorizan. El caso de uso comprueba el rol antes y les pasa la organización y la tienda. `collectedByPaymentMethod` es igual: lo usan un reporte del propietario y el dashboard, que ve cualquier miembro.
- El dashboard no lleva costo ni margen, porque también lo lee el administrador (#126). Este ve siempre su tienda, pida la que pida.
- Las alertas de stock se ordenan por urgencia antes de recortar la lista: un producto crítico puede tener más unidades que uno leve. El stock es de la organización; el promedio de ventas, de la tienda que ve la persona.
- `dailySales` suma ventas e ítems por separado y después los une. Unirlos antes contaría el total de una venta una vez por ítem.
- `report-queries.ts`, `sale-queries.ts` y `purchases.ts` importan de Prisma **solo tipos**, porque las pruebas de la web los empaquetan con esbuild y no pueden cargar el cliente. Por lo mismo cada consulta es una sola plantilla y un filtro opcional se escribe `$n IS NULL OR …`, sin `Prisma.sql`.
- **En la API, un reporte lee como máximo 366 días después de `from`** (`MAX_REPORT_SPAN_DAYS`), para que una petición no lea años de ventas. Alcanza para un año completo, también bisiesto. `resumen_ventas` del asistente usa el mismo tope. Las cohortes de clientes son la excepción: leen toda la historia. El estado y la valoración del inventario no tienen rango, porque son el stock de hoy (#429).
