# Reportes

Los reportes del negocio son solo del propietario: el administrador recibe 403 en la
web y en la API. Los montos van en pesos colombianos (COP, con dos decimales como
mucho) y los días son días de negocio de Colombia (America/Bogota, UTC-5 todo el año).

## Dónde se calculan

Desde #359 los números salen del núcleo, así la web, la API, el dashboard y el
asistente dan lo mismo:

| Módulo | Qué tiene |
|--------|-----------|
| `@pos/core/report-queries` | Las consultas compartidas: qué venta cuenta (`reportableSales`: ni anuladas ni borradas; las a crédito sí), ventas por día (`dailySales`), por producto (`salesPerProduct`), por categoría (`salesByCategory`), por vendedor (`salesBySeller`), lo cobrado por medio de pago (`dailyPaymentsByMethod`, `salePaymentsByMethod`), los más vendidos y las cubetas del dashboard (`topProductsByRevenue`, `salesTotalsByBucket`) y los meses con compra de cada cliente (`customerPurchaseMonths`). Reciben el cliente de Prisma de la entrada y la organización ya autorizada. |
| `@pos/core/sales-reports` | Los 5 reportes de ventas como casos de uso: reciben el actor y rechazan a quien no es propietario. |
| `@pos/core/financial-reports` | Entradas y salidas de dinero, pérdidas y ganancias y rentabilidad (#360, #771). |
| `@pos/core/inventory-reports` | Estado del stock, valorización, rotación y movimientos (#360). |
| `@pos/core/customer-reports` | Los 6 reportes de clientes (#361), igual: casos de uso solo del propietario. |

La API los sirve desde `pos-system-server/src/reports/` y la web los pide con `@pos/api-client`
(`pos-system-client/src/lib/api/report-requests.ts`, #678). El Excel lo arma la API en el
servidor y la web lo descarga ([ADR 0067](../../adr/0067-el-excel-se-arma-en-el-servidor.md),
#631 y #678). No hay exportación a PDF.

## Exportar a Excel deja su registro (#601)

Cada exportación a Excel de uno de los reportes que la tienen queda en la
[Bitácora](../auditoria/README.md) como `report.exported`, con el reporte y sus filtros
(`from`, `to`, `storeId` y, en el detallado, `period`). El archivo se arma solo si el
registro se confirma. Desde #631 el endpoint `/export` de cada reporte registra y arma el
archivo en la misma operación (por `exportReport` de `@pos/core/report-exports`); la web
lo descarga sin registrar aparte (#678), y si el registro falla, avisa y no hay archivo.
`POST /api/v1/reports/exports` (con `Idempotency-Key`) queda para quien arma el archivo
por su cuenta. Los códigos de los reportes están en
`@pos/core/report-export`. Desde #772 hay un código más, `payables.debts` (Cuentas por
pagar, sin rango de fechas), con su ruta `GET /api/v1/accounts-payable/export`: ver
[Cuentas por pagar](../cuentas-por-pagar/README.md). Desde #905, `receivables.debts` (Cuentas por cobrar, `GET /api/v1/accounts-receivable/export`) es el único que descarga también el administrador, con solo su tienda: ver [Cuentas por cobrar](../cuentas-por-cobrar/README.md).

## El Excel que arma la API (#631)

Cada uno de los 15 reportes tiene `GET /api/v1/reports/<familia>/<reporte>/export` (por ejemplo
`/reports/sales/by-product/export` o `/reports/inventory/stock-status/export`), con el mismo
esquema de query que el reporte (`from`, `to`, `storeId` y los filtros propios de cada uno) y solo
para el propietario (403 al administrador). Devuelve el `.xlsx`
(`Content-Disposition: attachment`, `Cache-Control: no-store`) y escribe `report.exported` con el
reporte y sus filtros en la misma transacción en que se calculan las cifras y se arma el archivo:
si el registro falla, la respuesta es 500 y no hay archivo; si armar el archivo falla, tampoco
queda el registro. Los datos salen de los mismos casos de uso del núcleo que el reporte en JSON;
las columnas y los encabezados, de `@pos/core/report-columns` (una columna sin encabezado hace
fallar la exportación). La hoja trae «Generado: …» (hora de Colombia), una fila en blanco y los
encabezados en negrita; los importes salen como números con formato de pesos (`"$"#,##0`) y los
porcentajes con `0.00"%"`, no como texto. Ventas por producto agrega Volumen y Alcohol (licorera)
o Talla y Color (zapatería) según el giro, como la web. `POST /reports/exports` sigue para quien
arma el archivo por su cuenta.

## Filtro de fechas en la web

Los reportes con período comparten `reports/components/date-range-picker.tsx`: los
campos «Desde» y «Hasta» y los períodos fijos (Hoy, Últimos 7 días, Últimos 30 días,
Este mes y Mes pasado). Los días son de Colombia e incluyen las dos fechas completas
([ADR 0050](../../adr/0050-los-dias-del-negocio-son-los-de-colombia.md)). «Hasta» no
puede ser anterior a «Desde» ni posterior a hoy: el campo lo dice y el reporte se queda
con el último rango válido. El Excel sale con las cifras de ese rango. El rango no va en
la URL: al abrir otro reporte vuelve a su valor inicial.

## Reportes de ventas en la API

Todos con `from` y `to` (días `AAAA-MM-DD`, ambos incluidos) y `storeId` opcional.
Responden 422 (RFC 9457, con el campo que falla) con una fecha mal escrita, un rango
invertido, una fecha fuera de los años 2000 a 2100 o un `to` más de 366 días después de
`from` (cabe un año completo hacia atrás, aunque tenga 29 de febrero). El tope lo pone
`readReportQuery()`, así lo heredan todos los reportes. La web no tiene ese tope:
sus atajos piden como mucho un año.

| Endpoint | Qué da | Filtros propios |
|----------|--------|-----------------|
| `GET /api/v1/reports/sales/detailed` | Totales del rango (ventas, vendido, costo, utilidad, margen, venta promedio, unidades) y una fila por periodo | `period`: `day` (por defecto), `week` (de lunes a domingo), `month` o `year` |
| `GET /api/v1/reports/sales/by-product` | Unidades, vendido, costo y utilidad de cada producto | — |
| `GET /api/v1/reports/sales/by-category` | Lo mismo por categoría, con las ventas que llevan la categoría y su parte del total | `categoryId` |
| `GET /api/v1/reports/sales/by-payment-method` | Lo cobrado con cada medio de pago | `paymentMethodId` |
| `GET /api/v1/reports/sales/by-seller` | Ventas, vendido y unidades por vendedor atribuido | — |

Reglas que conviene tener presentes:

- El costo de lo vendido es el **costo de ventas** (#597, [ADR 0064](../../adr/0064-el-costo-es-el-promedio-y-cada-venta-congela-el-suyo.md)):
  cada línea de venta guarda el costo unitario que su producto tenía al quedar hecha la
  venta (`sale_items.unit_cost`), y los reportes suman unidades × ese costo. Editar el
  costo de un producto no cambia un periodo con ventas hechas, y una venta anulada deja de
  contar con su costo. Las ventas anteriores al cambio tomaron una sola vez el costo que su
  producto tenía al migrar. Valorización del inventario y el estado del stock siguen con el
  costo del producto, que es el **costo promedio** (#598): su columna se llama así en la
  pantalla, el Excel y el contrato de la API.
- Lo cobrado por medio de pago cuenta cada pago el día en que se pagó, no el de la
  venta (#184), y no cuenta el medio Crédito, que es deuda (#177). Los demás reportes
  van por la fecha de la venta.
- En el reporte por categoría, «ventas» son las ventas con al menos un producto de la
  categoría (antes la web contaba líneas). Un producto borrado después de venderse
  sigue contando.

## Reportes financieros en la API

Con `from`, `to` y `storeId`, igual que los de ventas.

| Endpoint | Qué da |
|----------|--------|
| `GET /api/v1/reports/financial/cash-flow` | Entradas (lo cobrado, por la fecha de cada pago, sin el medio Crédito), salidas (los gastos, por su fecha) y neto, por periodo y por medio de pago |
| `GET /api/v1/reports/financial/profit-loss` | Vendido, costo de lo vendido, ganancia y márgenes, en total y por periodo |
| `GET /api/v1/reports/financial/profitability` | Vendido, costo, ganancia y margen por producto y por categoría |

- El periodo lo decide el largo del rango, no hay parámetro: por día hasta 8 días, por
  semana hasta 61, por mes hasta 366 y por año con 367.
- Gastos de operación (#577): `operatingExpenses` de Pérdidas y ganancias es la suma de
  los gastos no borrados del rango, por la fecha del gasto (un día de Colombia), y
  `expensesByCategory` la reparte por categoría de gasto, también las desactivadas, de la
  mayor a la menor. Cada fila de `data` trae sus `operatingExpenses`, y un periodo solo con
  gastos también sale. La ganancia neta es la bruta menos los gastos, y el margen neto es
  esa ganancia sobre lo vendido. La compra de mercancía no es un gasto de operación: su
  costo entra como costo de ventas al vender. Con `storeId` solo cuentan los gastos de esa
  tienda, sin los de todo el negocio, y la pantalla lo avisa con «No incluye los gastos
  generales del negocio»; sin `storeId` cuentan todos. El periodo anterior es otro rango y
  cuenta sus propios gastos.
- La web muestra «Gastos de operación» con el enlace «Ver gastos» (la lista de Gastos con el
  mismo rango y la tienda elegida), una línea por categoría en el desglose y la tarjeta «Gastos de operación
  por categoría» con barras. El Excel agrega la columna «Gastos de operación», una fila
  «Total» y una fila por categoría («Gastos: Arriendo»). Web, API y Excel dan las mismas
  cifras (`financial-reports.db.test.ts`).
- Entradas y salidas de dinero (antes Flujo de caja, #578, #771; las direcciones
  `/dashboard/reports/financial/cash-flow` y `/api/v1/reports/financial/cash-flow` no cambian):
  las salidas son los gastos y los pagos a proveedores. `expenseOutflows` suma los gastos no
  borrados del rango, por la fecha del gasto (un día de Colombia); `supplierPaymentOutflows`, los
  pagos a proveedores no borrados (`supplier_payments`), por la fecha de cada pago, también un día
  de Colombia sin hora; `cashOutflows` es la suma de las dos. `outflowsByMethod` reparte el total
  de las dos por medio de pago, del mayor al menor. Cada fila de `data` trae `outflows`,
  `expenseOutflows`, `supplierPaymentOutflows` y su `net` (entradas menos gastos y pagos a
  proveedores), y un periodo solo con salidas también sale. `netCashFlow` puede ser negativo. Las
  compras, los retiros de caja, las devoluciones y las rebajas de proveedores no son salidas: el
  retiro no sale del negocio, la devolución ya se descuenta al anular la venta, la compra se paga
  con los pagos y una rebaja baja el saldo sin mover dinero. Si el efectivo salió del cajón, el
  Retiro que se anota aparte tampoco cuenta, así el pago no se suma dos veces. Con `storeId` solo
  cuentan los gastos de esa tienda, sin los de todo el negocio ni los pagos a proveedores (una
  compra no tiene tienda), y la pantalla lo avisa con «No incluye los gastos generales del
  negocio, los pagos a proveedores ni los préstamos»; sin `storeId` cuentan todos. Pérdidas y ganancias no cambia
  al pagar una compra: la mercancía ya cuenta como costo de ventas al vender (ADR 0070).
- Préstamos (#833, spec #820, ADR 0073): `loanInflows` suma la plata entregada de cada préstamo con entrada, en
  la fecha de la entrada (`disbursedOn`), y entra en `cashInflows` y en `cashByMethod`; un préstamo sin entrada no
  suma. `loanPaymentOutflows` suma cada pago completo (capital e intereses) por su fecha y entra en
  `cashOutflows`, `outflowsByMethod` y el neto. Cada fila de `data` trae `loanInflows` y `loanPaymentOutflows`.
  Un préstamo o un pago borrado no cuenta. Con `storeId` ambos son 0 (un préstamo no es de una tienda) y la
  pantalla dice «No incluye los gastos generales del negocio, los pagos a proveedores ni los préstamos».
  Pérdidas y ganancias suma `loanInterest` («Intereses y otros cobros»): la parte de intereses de cada pago, por la
  fecha del pago, más lo descontado al desembolsar (capital menos lo entregado), en la fecha del préstamo. La
  ganancia neta es la bruta menos los gastos de operación y `loanInterest`; el margen neto usa esa neta. Recibir un
  préstamo o devolver capital no mueve la ganancia. El Excel suma las columnas «Préstamos recibidos» y «Pagos de
  préstamos» (Entradas y salidas) e «Intereses y otros cobros» (Estado de resultados). Las cifras salen de
  `@pos/core/financial-reports`. Ejemplo D (capital $10.000.000, entregados $9.800.000, un pago de $1.000.000 con
  $200.000 de intereses): entrada $9.800.000, salida $1.000.000, intereses y otros cobros $400.000
  (`loans-reports.db.test.ts`). Los campos son nuevos y los viejos no cambian: una app anterior sigue mostrando
  los reportes.
- La web muestra las tarjetas Entradas, Gastos, Pagos a proveedores, Pagos de préstamos (solo si hay) y Neto, y la tarjeta «Salidas por
  medio de pago» (con «Ver gastos»); la app, las mismas cifras. El Excel («Entradas y salidas de
  dinero») trae las columnas Entradas, Gastos, Pagos a proveedores, Salidas y Neto, una fila
  «Total» y una fila por medio de pago («Salidas: Efectivo»). Web, API, app y Excel dan las mismas
  cifras (`financial-reports.db.test.ts`, `report-excel.db.test.ts`, `reports.test.tsx`).

## Reportes de inventario en la API

| Endpoint | Qué da | Filtros |
|----------|--------|---------|
| `GET /api/v1/reports/inventory/stock-status` | Cada producto activo frente a su mínimo, con alertas | `categoryId`, `brandId`, `productId`, `lowStock`, `outOfStock` (`true` o `false`) |
| `GET /api/v1/reports/inventory/valuation` | Stock al costo, por producto, categoría y marca | `categoryId`, `brandId`, `productId` |
| `GET /api/v1/reports/inventory/rotation` | Veces al año que se vende cada producto y su clase A, B o C | `from`, `to`, `categoryId`, `brandId`, `productId` |
| `GET /api/v1/reports/inventory/movements` | Entradas, salidas y ajustes del rango, con totales por tipo | `from`, `to`, `storeId`, `productId` |

- Estado del stock y valorización son el stock de hoy: no reciben fechas, y sus pantallas
  en la web no muestran el filtro de período. El stock es de la organización, no de una
  tienda, así que la tienda solo filtra los movimientos.
- Rotación = unidades vendidas ÷ ((stock al empezar el rango + stock al terminarlo) ÷ 2)
  × (365 ÷ días del rango, ambos extremos incluidos). A: 10 o más; B: 5 o más; C: menos
  de 5. Sin ventas es 0.
- El stock al empezar y al terminar sale de los movimientos, así que un rango que ya
  pasó no depende del stock de hoy (salvo en un producto sin ningún movimiento, que
  tiene el actual). Si ambos son 0 y hubo ventas, se divide entre la mitad de lo
  vendido. La columna de stock del reporte sigue siendo la de hoy.
- Los movimientos detallan los 1.000 más recientes; el resumen cuenta todos.
  `totalAdjustments` suma las cantidades de los ajustes, y cada una es el stock que dejó
  el ajuste.

## Reportes de clientes en la API

`from`, `to` y `storeId` como en los de ventas, salvo las cohortes, que leen toda la
historia y solo filtran por `storeId` (si se envían `from` o `to`, se ignoran). Con
tienda, la cohorte de un cliente es el mes de su primera compra en esa tienda.

| Endpoint | Qué da |
|----------|--------|
| `GET /api/v1/reports/customers/summary` | Clientes del negocio, cuántos compraron y cuántos se crearon en el rango, compra promedio y lo vendido por cliente activo |
| `GET /api/v1/reports/customers/top` | Compras, gasto, ticket, última compra y frecuencia (compras por cada 30 días) de cada cliente que compró |
| `GET /api/v1/reports/customers/segments` | Los clientes que compraron, por gasto: VIP (10 %), Premium (20 %), Regular (40 %) y Ocasional (el resto); cada uno de los tres primeros tiene al menos un cliente |
| `GET /api/v1/reports/customers/retention` | Activos (compraron hace 30 días o menos, contados desde hoy), inactivos, nuevos (una sola compra en el rango), recurrentes y días entre compras |
| `GET /api/v1/reports/customers/activity` | Los clientes según los días desde su última compra del rango: 0-30, 31-90, 91-180, más de 180 y sin compras; de cada grupo, cuántos son, lo que gastó cada uno en promedio y el promedio de esos días |
| `GET /api/v1/reports/customers/cohorts` | Los clientes por el mes de su primera compra y cuántos vuelven en los 12 meses siguientes; las 12 cohortes más recientes |

Reglas:

- Los días desde la última compra se cuentan hasta hoy entre días de Colombia (quien
  compró ayer lleva 1; una venta con fecha futura cuenta como 0). El promedio de cada
  grupo va redondeado al entero; un grupo sin clientes no tiene días (`null` en la API,
  `N/A` en la web y en la exportación).
- Los "nuevos" no son lo mismo en los dos reportes que los traen: en el resumen son los
  clientes creados en el rango; en la retención, los que compraron una sola vez en él.
- Solo cuentan los clientes que no están borrados. Una venta sin cliente no es de
  ningún reporte de clientes; las anuladas tampoco y las a crédito sí.
- La tienda filtra las compras. Los clientes son del negocio, no de una tienda: el
  total de clientes no cambia, y quien no compró en ella cuenta como inactivo o sin
  compras.

## Dashboard (#362)

El dashboard es de **cualquier miembro**. El propietario ve todas las tiendas o la que
elija con `storeId`; el administrador recibe siempre la suya, pida la que pida, y sin
tienda asignada recibe 403. El cálculo está en `@pos/core/dashboard`, que llama la API
(`pos-system-server/src/dashboard/`); la web la pide con `@pos/api-client`
(`pos-system-client/src/lib/api/dashboard.ts`, #678).

| Endpoint | Qué da | Filtros propios |
|----------|--------|-----------------|
| `GET /api/v1/dashboard/kpis` | Vendido, número de ventas y venta promedio de hoy, de ayer y el cambio en % (si ayer fue 0 y hoy no, 100) | — |
| `GET /api/v1/dashboard/sales-by-period` | Una fila por hora, día o mes, también las que no vendieron | `period`: `day` (últimas 24 horas), `week` (por defecto: hoy y los 7 días anteriores), `month` (hoy y los 30 anteriores) o `year` (este mes y los 12 anteriores); `date`: el día en que termina |
| `GET /api/v1/dashboard/top-products` | Los productos que más vendieron, con su parte del total | `period`: `today`, `week` (por defecto), `month` o `year`; `limit`: 1 a 100 (10) |
| `GET /api/v1/dashboard/cash-status` | Lo cobrado un día por medio de pago, con las mismas reglas que el reporte | `date` (hoy) |
| `GET /api/v1/dashboard/stock-alerts` | Productos activos en su stock mínimo o por debajo | — |

Todos aceptan `storeId` y responden 422 con un filtro mal escrito. No tienen `from` y
`to`: los periodos son fijos y como mucho de un año.

Alertas de stock:

- `severity`: `critical` (agotado o bajo el 20 % del mínimo), `warning` (bajo el 50 %) o
  `info`. Van de lo más grave a lo menos y, dentro de cada nivel, de menos a más unidades.
  Salen como mucho 50, las más graves.
- `dailySalesAverage` son las unidades vendidas en los últimos 30 días de Colombia (hoy
  incluido) entre 30; `daysUntilStockout`, las unidades que quedan entre esa media,
  redondeado, y `null` si no se vendió.
- El stock es de la organización, no de cada tienda: con `storeId` (y para el
  administrador) solo la media cuenta las ventas de la tienda.

### En la app (#629)

El Inicio de la app muestra con estos endpoints lo mismo que el Panel de la web: indicadores, ventas por periodo, los cinco productos más vendidos, lo cobrado hoy por método de pago (el Total del día, las transacciones, el promedio y el más usado se suman de esas filas, como en la web) y las alertas de stock. Abre en «Hoy», como la web, y el selector de tienda es solo del propietario.

## Los reportes en la app (#632)

Están en `pos-system-app/src/features/reports/`. «Reportes» se abre desde «Más», solo para el
propietario; el administrador no lo ve y, si llega a la ruta, vuelve al Inicio. Hoy están los 5 de
ventas, los 4 de inventario, los 3 financieros (#633) y los 3 de clientes (#635); un grupo o un reporte que la app aún no tiene no sale en la lista.

Un reporte es una llamada a `defineReport()` (`report-screen.tsx`): su nombre en la ruta, título,
descripción, cómo se lee (`read`), cómo se pide su Excel (`excel`), cuándo está vacío (`isEmpty`) y
qué pinta con los datos (`Content`). Lo demás lo pone la plantilla: los filtros de fechas, la tienda,
la carga, el error con «Reintentar», «No hay datos en este período», deslizar para actualizar y
«Exportar». Para agregar uno se escribe su archivo y se lista en `catalog.ts`; las rutas
(`/reports` y `/reports/[report]`) no cambian. `period` cambia el período con que abre (por defecto
Este mes; `{ lastDays }` o `{ lastMonths }` cuentan hacia atrás desde hoy) y con `period: false` no hay filtro de fechas ni de tienda (el stock de hoy);
`store: false` quita solo la tienda. `blocks.tsx` trae las piezas de `Content`:
tarjetas (`Stat`), secciones, barras horizontales y la lista que reemplaza a la tabla.

- **Inventario (#634):** los mismos filtros que la web: estado y valoración sin filtros, movimientos y
  rotación sin tienda; la rotación abre en los últimos 90 días, como la web.
- **Fechas:** `report-range.ts` cuenta los días en hora de Colombia
  ([ADR 0050](../../adr/0050-los-dias-del-negocio-son-los-de-colombia.md)). Abre en «Este mes»; la web
  abre en los últimos 30 días. El calendario no deja pasar de hoy ni de los 366 días que lee la API.
- **Financieros (#633):** están en `financial/`. Los totales son los de la API; como en la web, la app solo
  calcula el porcentaje de cada medio de pago en Entradas y salidas de dinero. Cada punto de la tendencia se nombra por
  su periodo (`periodLabel`): el día, la semana recortada a las fechas escogidas, el mes o el año, con los
  mismos cortes de la tabla de arriba. «Ver gastos» abre Gastos con el mismo rango y tienda.
- **Clientes (#635):** están en `customers/`: Mejores clientes, Segmentos y Retención. Mejores y Segmentos
  leen además el resumen de clientes; Retención lee la retención, los grupos por actividad y las cohortes
  (que no reciben fechas). Retención abre en los últimos 12 meses, como la web (`period` de
  `defineReport()`). En Segmentos la app suma las filas para los ingresos y la fila «Total», como la web.
  La gráfica de cohortes sigue la más antigua de las 6 que se listan (la web grafica la más reciente, que
  casi no tiene meses) y ninguna cohorte muestra meses que no han llegado.
- **Cifras:** las de la API, sin recalcular. Los totales de los reportes por producto, categoría,
  método y vendedor son la suma de las filas, igual que en la web, porque la API no los manda.
- **Gráficas:** `LineChart` y `BarChart` de `src/ui/charts/`
  ([ADR 0069](../../adr/0069-las-graficas-de-la-app-son-de-gifted-charts.md)), con `labels` y `series`
  cuando comparan varias series; una serie puede ir punteada (`dashed`) o sin relleno (`filled: false`). La comparación de categorías muestra las 5 con más ingresos. Si
  los grupos de `BarChart` no caben, la gráfica se desliza y abre en los días más recientes.
- **Exportar:** `use-excel-export.ts` baja el archivo con la sesión de la app, lo guarda en la caché
  (uno a la vez) y abre el menú de compartir. Cambiar un filtro o salir del reporte cancela la
  exportación, para no compartir un archivo que ya no es el de la pantalla.

## Cómo añadir un reporte

1. La consulta, si la comparten varios, en `packages/core/src/adapters/prisma/report-queries.ts`:
   una plantilla de `$queryRaw` por consulta, con los filtros opcionales como
   `(${valor}::uuid IS NULL OR …)` y solo tipos importados de Prisma (las pruebas
   unitarias de la web empaquetan el núcleo).
2. El caso de uso en un módulo de reportes del núcleo (como `sales-reports.ts`), con
   `assertOwner(actor)` y el redondeo a dos decimales.
3. La web lo llama desde su server action; la API, con una ruta en
   `pos-system-server/src/reports/` que extiende `reportQuery` de `report-query.ts` y
   la lee con `readReportQuery()` (comprueba el rango). Se lista en
   `src/contract/routes.ts`, y `pnpm --filter @pos/server contract:generate`
   actualiza el contrato y `@pos/api-client`.
4. Pruebas en `*.db.test.ts` del server: datos sembrados con totales calculados a mano,
   bordes de día en hora de Colombia, filtros, 403 del administrador, aislamiento
   entre organizaciones y la paridad con la web (la server action corre de verdad,
   solo con la sesión reemplazada; ver `sales-reports.db.test.ts`).
