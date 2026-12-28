# Cuentas por cobrar

Lo que los clientes le deben al negocio por ventas a crédito (GLOSSARY.md: «Cuentas por cobrar», «Saldo por cobrar»). El saldo es de cada venta y se calcula, no se guarda ([ADR 0012](../../adr/0012-el-credito-es-estado-de-la-venta.md)). Spec #893.

## Ver quién debe (#897)

- **Núcleo:** `@pos/core/receivable-figures` (`accountsReceivableOf`) es el único cálculo de las cifras ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)): total por cobrar, lo vencido, lo de los próximos 7 días y una fila por cliente con su saldo, lo vencido, cuántas ventas suma y el vencimiento más viejo. El Aviso de vencimientos ya toma de ahí sus montos de «Por cobrar a clientes» (`receivablesDue` y `loadDueReceivables`); lo usarán también la cuenta del cliente, la tarjeta del Panel, el Excel y el asistente. La condición de vencido es `dueStateOf` / `isPastDue`, la misma de `isOverdue` en las ventas. `@pos/core/accounts-receivable` lee las ventas (`loadReceivableSales`: una línea por venta con saldo, con su tienda, para el Excel) y arma la vista (`getAccountsReceivable`).
- **Qué suma:** las ventas a crédito (`PENDING` u `OVERDUE`) con total mayor que 0, sin borrar ni anular, con saldo mayor que 0. Los pagos con un medio de tipo crédito no cuentan como cobrados. Un cliente desactivado sigue saliendo mientras deba. Las ventas viejas sin cliente van juntas en la fila «Sin cliente».
- **Lo vencido** es el saldo de las ventas cuyo vencimiento ya pasó en Colombia: es el mismo total de Ventas filtrada por «Vencida». **Próximos 7 días** va de hoy a siete días después, ambos incluidos, sin lo vencido (la misma ventana de Cuentas por pagar).
- **Orden:** primero las filas con algo vencido, del vencimiento más viejo al más nuevo; después las demás por vencimiento, y las que no tienen fecha al final.
- **Tiendas:** el propietario ve todas o filtra por una; el administrador recibe siempre solo lo de su tienda, aunque pida otra, y si un cliente debe en dos tiendas ve solo su parte.
- **Búsqueda:** por nombre, documento o teléfono, sin distinguir mayúsculas ni tildes; los números se comparan sin espacios ni signos. Solo filtra las filas: el resumen no cambia.

### API

`GET /api/v1/accounts-receivable` (`storeId?`, `search?`), cualquier miembro: `{ store, summary, customers }`. `store` es la tienda que se ve (`null` si son todas); `summary` trae `total`, `overdue`, `customers`, `overdueCustomers`, `withoutCustomer` (lo de «Sin cliente», ya incluido) y `upcoming` (`from`, `to`, `amount`, `count`). 404 «Tienda no encontrada» con una tienda de otro negocio. Es una lectura: no deja registro en la Bitácora.

### Web

`/dashboard/accounts-receivable`, en el menú para el propietario y el administrador: las tarjetas Total por cobrar, Vencido y Próximos 7 días; el buscador, el filtro de tienda (solo el propietario) y Todos o Vencidos; una fila por cliente con documento y teléfono, saldo, lo vencido, ventas y el vencimiento más viejo. El administrador ve un aviso de que solo ve su tienda. Sin nada por cobrar, la pantalla dice «Ningún cliente te debe». Mientras llegan las cifras de otra tienda muestra carga, no las anteriores; un error deja visibles el buscador y el selector, con un texto para la tienda que no existe (404), el administrador sin tienda (403) y la conexión. El selector lista también las tiendas inactivas, porque el total las incluye. Se vuelve a pedir sola cada 30 s ([ADR 0048](../../adr/0048-las-pantallas-que-otros-cambian-se-vuelven-a-pedir-solas.md)).

### Tarjeta en el Panel (#904)

La web muestra en el Panel la tarjeta «Cuentas por cobrar» (propietario y administrador), arriba de Cuentas por pagar y con otro color de icono: «Total por cobrar» y «Vencido» con sus clientes, y «Ver cuentas por cobrar» abre la pantalla. Lee `GET /api/v1/accounts-receivable`, el mismo cálculo de la pantalla, sin sumar nada aparte. A diferencia de Cuentas por pagar, sí sigue el filtro de tienda del Panel (el propietario); el administrador ve solo su tienda. Con nada por cobrar la tarjeta sigue ahí con $ 0 y «Nada vencido». Si no carga, solo la tarjeta muestra «No se pudo cargar lo que te deben» con «Reintentar», y el resto del Panel sigue. Se actualiza sola cada 30 s, con el botón de actualizar del Panel y al registrar, corregir o borrar un abono (comparte la clave `['sales', organización, 'accounts-receivable']` con la pantalla).

## Ver la cuenta de un cliente (#898)

- **Núcleo:** `@pos/core/customer-account` (`getCustomerAccount`) lee las ventas con el mismo `loadReceivableSales` y `accountsReceivableOf` de la lista, así que el saldo de la cuenta es el de su fila y el de `GET /customers/{id}/balance`. Los abonos son los cobrados (sin los pagos con medio Crédito ni los borrados) de las ventas a crédito del cliente, también las ya saldadas, los 50 más recientes.
- **Tiendas:** el propietario ve todas; el administrador solo la suya, también en «Sin cliente». Si el cliente existe pero no debe en esa tienda, recibe todo en cero, sin ninguna cifra de otra. Un cliente de otro negocio es 404.
- **«Sin cliente»:** junta las ventas viejas sin cliente; cada una se abona por separado desde su detalle, porque pueden ser personas distintas.
- **Un cliente desactivado** se ve mientras deba.

### API (cuenta)

`GET /api/v1/accounts-receivable/customers/{id}` y `GET /api/v1/accounts-receivable/without-customer`, cualquier miembro: `{ customer, store, summary, debts, payments }`. `summary` trae `balance`, `overdue`, `salesCount`, `storesCount` y `upcoming`; cada deuda trae `saleId`, `saleNumber`, `saleDate`, `dueDate`, `total`, `paid`, `balance`, `state` (`OVERDUE`, `UPCOMING`, `LATER`, `UNDATED`) y `store`. Es una lectura: no deja registro en la Bitácora.

### Web (cuenta)

`/dashboard/accounts-receivable/{cliente}` y `/sin-cliente`: saldo con Vencido y Próximos 7 días, «Lo que debe» y «Abonos». Se abre desde una fila de la lista o con «Ver cuenta» en la ficha del cliente; cada venta o abono abre el detalle de la venta. Un aviso explica lo del administrador, lo de «Sin cliente» y lo del cliente desactivado. Se vuelve a pedir sola cada 30 s.

### Pendiente en otros tickets del spec #893

El abono repartido, con sus botones «Recibir abono» y «Cobrar por WhatsApp» de la cuenta (#899), los saldos iniciales (#900), WhatsApp (#903), el Excel, el asistente y la pantalla de la app.
