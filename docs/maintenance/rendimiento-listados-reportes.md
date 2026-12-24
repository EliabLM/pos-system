# Rendimiento de listados y reportes

Cómo se miden los listados y reportes con un volumen grande, y las reglas que los mantienen rápidos (#28).

## Reglas

- **Los listados que crecen leen una página.** Ventas, compras, movimientos de stock y clientes usan `take`/`skip` (`pageArgs()` en `pos-system-client/src/actions/common.schemas.ts`; 50 filas por defecto, máximo 200). Ningún `findMany` de ventas, compras o movimientos trae la tabla entera. La tabla de ventas pagina por cursor desde el núcleo (`findSales`, la misma paginación de `GET /api/v1/sales`, ordenada por fecha de venta; #370): trae 50 y "Cargar más ventas" pide las siguientes. El orden de toda página termina en `id` (`orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]`): varias filas comparten fecha (las líneas de una venta se escriben juntas) y sin una última clave única `skip`/`take` repite u omite filas entre páginas. Las únicas lecturas sin `take` están acotadas por un registro: las líneas de una venta o de una compra, y las ventas anuladas de un turno en su cierre.
- **Los reportes agregan en la base de datos.** Se usa `groupBy`/`aggregate` de Prisma cuando alcanza, y SQL con parámetros (`@pos/core/report-queries`, desde #359) cuando hay que agrupar por día de negocio (America/Bogota) o cruzar tablas. Al servidor llega una fila por día, producto, vendedor o cliente, nunca una por venta. Los reportes siguen exigiendo rango de fechas.
- **El detalle de un reporte tiene tope.** El reporte de movimientos de inventario lista los 1 000 más recientes. Su resumen cuenta todos, y la página avisa cuando el detalle está recortado. El historial de compras de un cliente lista las 200 más recientes. Su resumen también cuenta todas.
- **La venta se guarda con un número fijo de consultas.** Las líneas y los pagos se insertan con `createMany`. El stock de todas las líneas pasa por `recordStockMovements()`, que bloquea los productos en orden de id, comprueba la existencia y hace un solo `UPDATE` y un solo insert de movimientos.
- **Índices de los listados** (migración `20261206020000_indices_listados`): `(organization_id, is_deleted, created_at)` en ventas, compras y clientes, y `(organization_id, created_at)` en movimientos.

## Medir

Usa solo una base local desechable, porque el seed y la medición escriben datos.

```bash
# 1. Base migrada y con el seed sintético (ver pos-system-client/AGENTS.md)
pnpm --filter @pos/server db:deploy
NODE_ENV=test POS_SEED_ALLOW_RESET=1 pnpm -C pos-system-client db:seed

# 2. Volumen grande: 10 000 ventas (~25 000 líneas y movimientos), 2 000 clientes, 1 000 compras
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f pos-system-server/scripts/db/perf-seed.sql
#    otros volúmenes: -v ventas=50000 -v clientes=10000

# 3. Mediana de 5 corridas por consulta, en tabla Markdown
cd pos-system-client && node scripts/perf/bench.mjs 5
```

`bench.mjs` llama las server actions reales con Prisma real. Solo la sesión se reemplaza por la del propietario demo. Se niega a correr si `DATABASE_URL` no apunta a `localhost`.

## Umbral acordado

Con 10 000 ventas y un rango de un año, en el VPS de desarrollo (ARM, compartido), la mediana debe quedar por debajo de:

- **150 ms** en los listados (página de 50) y en crear una venta;
- **300 ms** en los reportes y el dashboard.

## Medición de #28 (2026-12-06)

Seed por defecto de `perf-seed.sql`. Rango del 2025-12-06 al 2026-12-06. Mediana en ms y tamaño de la respuesta en KB. El VPS es compartido, así que las cifras bajas varían unos ±30 ms entre corridas.

| Consulta | Antes (ms) | Antes (KB) | Después (ms) | Después (KB) |
|---|---:|---:|---:|---:|
| Listado ventas (pág. 1) | 161 | 224 | 88 | 286 |
| Ventas pendientes | 10 | 0 | 5 | 0 |
| Listado compras (pág. 1) | 30 | 171 | 26 | 171 |
| Compras recibidas | 386 | 2 750 | 26 | 172 |
| Listado movimientos (pág. 1) | 23 | 56 | 8 | 55 |
| Movimientos por rango (1 año) | 5 079 | 27 324 | 8 | 55 |
| Listado clientes (pág. 1) | 12 | 44 | 11 | 44 |
| Dashboard KPIs | 2 | 0 | 2 | 0 |
| Dashboard ventas por periodo (año) | 203 | 1 | 25 | 1 |
| Dashboard top productos (año) | 3 194 | 2 | 56 | 2 |
| Reporte ventas (1 año) | 2 824 | 2 | 71 | 2 |
| Ventas por producto (1 año) | 2 546 | 45 | 33 | 45 |
| Ventas por categoría (1 año) | 2 746 | 0 | 32 | 0 |
| Ventas por medio de pago (1 año) | 453 | 0 | 11 | 0 |
| Ventas por vendedor (1 año) | 977 | 0 | 41 | 0 |
| Movimientos de inventario (1 año) | 1 663 | 7 141 | 64 | 286 |
| Rotación de inventario (1 año) | 169 | 41 | 124 | 41 |
| Resumen de clientes (1 año) | 450 | 0 | 13 | 0 |
| Top clientes (1 año) | 470 | 471 | 93 | 471 |
| Segmentos de clientes (1 año) | 440 | 0 | 111 | 0 |
| Retención de clientes (1 año) | 1 175 | 0 | 57 | 0 |
| Cohortes | 210 | 13 | 56 | 13 |
| Actividad de clientes (1 año) | 1 030 | 1 | 54 | 1 |
| Pérdidas y ganancias (1 año) | 2 834 | 1 | 70 | 1 |
| Rentabilidad (1 año) | 2 148 | 32 | 42 | 32 |
| Entradas y salidas de dinero (1 año) | 679 | 1 | 80 | 1 |
| Crear venta de 10 ítems | 72 | 10 | 28 | 10 |

El listado de ventas pesa más después porque la base ya tenía las ventas que dejaron las corridas anteriores de la medición. Su tiempo se va casi todo en traer las líneas con su producto, marca y categoría para las 50 ventas de la página. Los índices nuevos llevan la consulta de la página de 4 a 13 ms a menos de 0,3 ms en `EXPLAIN ANALYZE`, y esa ganancia crece con el número de ventas de la organización.
