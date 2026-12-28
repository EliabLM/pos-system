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

## Recibir un abono repartido (#899)

- **Núcleo:** `@pos/core/receivable-allocation` (cálculo puro: ordena y reparte) y `@pos/core/customer-payment-allocation` (`previewCustomerPayment` y `recordCustomerPayment`). La vista previa y el guardado usan el mismo `loadReceivableSales` de la cuenta y el mismo reparto.
- **Orden:** primero el vencimiento más viejo; lo que no tiene vencimiento va al final y los empates van por la fecha y hora de la venta, el mismo orden de la cuenta del cliente. Queda un abono en cada venta o saldo inicial que recibe algo (desde #901).
- **Tope:** no recibe más de lo que el cliente debe en lo que ve quien cobra. El propietario cobra en todas las tiendas; el administrador solo en la suya (en el ejemplo de #893, el de Centro llega a $130.000).
- **Turno:** todos los abonos entran en el turno abierto propio; sin turno, o con el turno en cierre, responde 409. El medio Crédito no se acepta.
- **Concurrencia (ADR 0010):** bloquea las ventas a crédito del cliente por id y luego el turno, y vuelve a calcular el reparto. Si ya no es el de la vista previa, 409 sin guardar nada; dos abonos repartidos a la vez se esperan y el segundo no guarda nada.
- **Todo o nada** con `Idempotency-Key` (ADR 0003): reintentar con la misma clave no cobra dos veces.
- **Marca (#939):** cuando el reparto toca más de una venta o saldo inicial, cada abono guarda el mismo `sale_payments.allocation_id` (columna nueva, `uuid` nulo, sin FK; igual que `supplier_payments`) y `GET` de la cuenta del cliente lo devuelve como `allocationId` en cada abono (`null` si fue a una sola o es anterior a #939). La web y la app escriben «(repartido)» junto a la venta o el saldo inicial. Se eligió una columna y no leer la Bitácora: es un dato del abono, se lee en la misma consulta de la cuenta (50 filas) y no depende de que la fila de `audit_logs` exista ni de filtrar su JSON por cada abono.
- **Después:** cada abono es uno normal y se corrige o se borra en su venta con las reglas de hoy. En la Bitácora queda un `sale_payment.created` por venta, con la tienda de la venta y el mismo `allocationId` cuando hay más de una parte.
- **«Sin cliente»** no admite abono repartido: no hay ruta, y su cuenta sigue con «Abonar» venta por venta.

### API (abono repartido)

- `GET /api/v1/accounts-receivable/customers/{id}/payment-allocation?amount=`: `{ customerId, amount, balance, store, lines }`. Cada línea trae `saleId`, `saleNumber`, `saleDate`, `dueDate`, `state`, `store`, `balance`, `amount` (0 si no alcanza) y `remaining`. Si `amount` pasa de `balance`, reparte hasta `balance` y no da error: la pantalla muestra el máximo.
- `POST /api/v1/accounts-receivable/customers/{id}/payments` con `Idempotency-Key`: `{ amount, paymentMethodId, reference?, notes?, allocation: [{ saleId, amount }] }`, el reparto de la vista previa solo con las ventas que reciben algo. 201 con `{ allocationId, customerId, amount, balance, payments: [{ id, saleId, saleNumber, amount, remaining }] }`. 409 sin turno, en cierre o con el reparto cambiado; 422 si pasa del saldo, no debe nada, el reparto no suma o el medio es Crédito; 404 con un cliente de otro negocio.

### Web (abono repartido)

«Recibir abono» en la cuenta de un cliente con saldo abre el diálogo: monto que entregó, medio de pago (Efectivo por defecto, sin Crédito), nota, el turno donde entra y «Así se reparte» con lo que se abona y lo que queda en cada venta. Si el monto pasa de lo que debe, el campo dice el máximo, el reparto se ve con el máximo y el botón queda deshabilitado. Si la vista previa falla, lo dice con «Reintentar». Si el reparto cambió, dice qué abono entró mientras tanto y pide confirmar; sin turno ofrece «Abrir turno». Si se cae la conexión al guardar, el diálogo congela el monto, el medio, la nota y el reparto que se enviaron, y «Reintentar» reenvía ese mismo cuerpo con la misma clave aunque la vista previa cambie: si el abono ya había quedado, el servidor devuelve la misma respuesta y no cobra dos veces. Al guardar, un aviso dice cuántos abonos quedaron, cuánto sigue debiendo y qué ventas quedaron pagadas.

## Anotar lo que un cliente ya debía (#900)

- **Núcleo:** `@pos/core/customer-opening-balances` guarda el saldo inicial en su propia tabla, `customer_opening_balances` (cliente, tienda, monto, vencimiento y nota), aparte de las ventas ([ADR 0074](../../adr/0074-el-saldo-inicial-de-un-cliente-no-es-una-venta.md)). No entra en los reportes de ventas, el stock, la ganancia ni el Panel.
- **Cifras:** `loadReceivableDebts` junta las ventas con saldo y los saldos iniciales, y `receivable-figures` los suma igual en el total, lo vencido y los próximos 7 días. Cada fila de cliente trae `openingBalancesCount` aparte de `salesCount` (que solo cuenta ventas) y el resumen trae `openingBalances` (saldo, vencido y cuántos).
- **Quién:** solo el propietario anota, edita o borra; el administrador ve los de su tienda (404 si es de otra). El cliente puede crearse en el mismo paso (`customer` en vez de `customerId`), en la misma transacción: si el documento ya existe, no queda nada guardado.
- **Vencimiento:** obligatorio y puede ser una fecha pasada; entonces sale vencido desde ese día.
- **Borrar:** es un borrado lógico. Un cliente con saldos iniciales no se borra, solo se desactiva (422), y desactivado sigue en Cuentas por cobrar mientras deba; también se le anotan saldos. Una tienda con saldos iniciales tampoco se borra (409).
- **Concurrencia:** al anotar o al pasar el saldo a otro cliente, el cliente y la tienda se bloquean con `FOR SHARE`, así que no se cruzan con borrarlos.
- **Documento del cliente nuevo:** se guarda sin puntos ni espacios (`1.143.880.214` queda `1143880214`), para que el índice único lo compare con el que ya existe.
- **Bitácora:** «Saldo inicial de cliente anotado», «modificado» (con lo que cambió y siempre el cliente de antes) y «borrado», con ids y sin nombres (ADR 0065); la descripción resuelve los nombres al leer.

### API (saldos iniciales)

`POST /api/v1/accounts-receivable/opening-balances` (propietario, con `Idempotency-Key`), `GET /{id}` (cualquier miembro, el administrador solo su tienda), `PATCH /{id}` y `DELETE /{id}` (propietario, sin `Idempotency-Key`). La ruta va bajo Cuentas por cobrar porque `/opening-balances` ya es el saldo inicial de un proveedor. En las deudas de la cuenta, cada una trae `kind` (`SALE` u `OPENING_BALANCE`), `openingBalanceId` y `saleId`/`saleNumber` en `null` si es un saldo inicial.

### Web (saldos iniciales)

«Anotar saldo inicial» en Cuentas por cobrar (propietario): buscar el cliente, también los desactivados, o crearlo ahí mismo (si la búsqueda falla lo dice, con «Reintentar»), tienda, monto, vencimiento (avisa si ya pasó) y nota. La lista dice «3 (1 saldo inicial)» y el total «incluye saldos iniciales»; en la cuenta del cliente cada saldo inicial abre `/dashboard/accounts-receivable/saldos-iniciales/{id}`, con Editar y Borrar para el propietario. Al borrar un cliente con saldos iniciales, la ficha ofrece desactivarlo.

## Recibir abonos de un saldo inicial (#901)

- **Un abono, dos dueños posibles:** `sale_payments` guarda los abonos de las ventas y de los saldos iniciales (`customer_opening_balance_id`). Un CHECK de la base exige que cada abono sea de una venta o de un saldo inicial, nunca de los dos ni de ninguno, y el trigger que pone la organización la toma de cualquiera de los dos. Los abonos que ya existían no cambian.
- **Núcleo:** `@pos/core/opening-balance-payments` registra, corrige y borra un abono suelto con las mismas reglas que el de una venta: turno abierto propio (409 sin turno o en cierre), sin el medio Crédito, nunca más que el saldo, y se corrige o se borra solo mientras su turno siga abierto (también lo frena el trigger de la base). Un administrador cobra los de su tienda (404 los de otra) y no toca abonos del turno de otro (403).
- **Concurrencia (ADR 0010):** el abono bloquea el saldo inicial (`FOR UPDATE`) y después el turno; dos abonos a la vez se esperan y el segundo, si ya no cabe, responde 422. Editar o borrar el saldo inicial lo bloquea antes de contar sus abonos.
- **La tienda se lee con el saldo bloqueado (#930):** registrar, corregir o borrar un abono bloquea el saldo inicial y solo entonces lee su tienda y su visibilidad; así, si el propietario le cambia la tienda a la vez, la Bitácora guarda la tienda con la que quedó y un administrador de la tienda anterior ya no lo ve (404, sin guardar nada). Las pruebas contra Postgres sostienen el bloqueo con una transacción abierta que mueve el saldo de tienda.
- **Idempotencia y carreras (#930):** corregir o borrar con la misma `Idempotency-Key` devuelve lo mismo sin repetir el cambio ni la Bitácora, y con otro cuerpo responde 422; un abono repartido a la vez que uno suelto al mismo saldo nunca cobra de más.
- **Formulario de abono congelado (web y app, #930):** en la web, el formulario de abono (de una venta y de un saldo inicial) sigue el patrón del abono repartido: tras un fallo de red o un 5xx guarda el intento, deshabilita monto, medio, referencia y notas, y «Reintentar» manda el mismo cuerpo con la misma clave. Un 401, 403 o 429 en el reintento sigue siendo duda (ADR 0051), también en el abono repartido. «Descartar intento» vuelve a leer la venta o el saldo con sus abonos y solo entonces suelta la clave y deja escribir; si la lectura falla sigue congelado. Mientras el intento está congelado o enviándose, la X, Escape y el clic fuera no cierran el diálogo. En la app, salir del formulario de editar un saldo inicial con el cambio en vuelo pide confirmar, y al guardar cierra sin preguntar. El detalle del saldo inicial en la app muestra siempre «Abonado» y la marca «Vencida» como la web.
- **Con abonos, el saldo inicial queda fijo:** `PATCH` y `DELETE` del saldo inicial responden 409 y su detalle trae `canChange: false`.
- **Abono repartido:** reparte entre las ventas y los saldos iniciales, primero lo que vence antes; si empatan, por la fecha de la venta o del día en que se anotó el saldo. Bloquea las ventas, luego los saldos iniciales y al final el turno. Cada línea trae `kind`, y `saleId`/`saleNumber` u `openingBalanceId`.
- **Dónde cuenta:** en el efectivo esperado (conteo, cierre, cierre forzado y retiros), el reporte de cierre y el historial del turno, Entradas y salidas de dinero, el reporte de lo cobrado por medio de pago y la caja del día del Panel, con cualquier medio. No suma a ventas, vendedores, productos ni Pérdidas y ganancias, y sale de todo lo cobrado si se filtra por vendedor. `GET /customers/{id}/balance` sigue siendo el saldo de las ventas.
- **Bitácora:** `sale_payment.created`, `updated` y `deleted`, con `customerOpeningBalanceId` y la tienda del saldo inicial; la descripción dice «Saldo inicial: $ X».

### API (abonos de un saldo inicial)

`POST /api/v1/accounts-receivable/opening-balances/{id}/payments` (`{ paymentMethodId, amount, reference?, notes? }`), `PATCH /{paymentId}` y `DELETE /{paymentId}`, cualquier miembro, con `Idempotency-Key` como los abonos de una venta. Responden el saldo inicial con `paid`, `balance` y sus abonos (cada uno con `lockReason` si ya no se puede cambiar). En la cuenta del cliente, cada abono trae `sale` o `openingBalance`. El abono repartido recibe `allocation: [{ saleId | openingBalanceId, amount }]` (422 si una parte trae los dos o ninguno) y responde cada abono con `kind` y `openingBalanceId`.

### Web (abonos de un saldo inicial)

El detalle del saldo inicial muestra lo abonado, el saldo y sus abonos, con «Recibir abono» mientras deba (deshabilitado con un aviso si no tienes turno abierto o está en cierre), y el lápiz y la caneca de cada abono mientras su turno siga abierto. Editar y Borrar el saldo inicial desaparecen si ya tiene abonos. En la cuenta del cliente, «Recibir abono» reparte también entre los saldos iniciales («Saldo inicial · vence …» en «Así se reparte»), y en «Abonos» la columna «Venta o saldo inicial» abre el que corresponde.

## Cobrar por WhatsApp (#903)

Un botón en la cuenta de un cliente abre WhatsApp con el mensaje de cobro escrito. POS no envía nada ni usa una API: es un enlace `https://wa.me/<celular>?text=<mensaje>` que la persona revisa y envía.

- **Núcleo:** `@pos/core/collection-message` (puro: el texto, el celular, los festivos y las advertencias) y `@pos/core/collection-contacts` (`getCollectionMessage` y `recordCollectionOpened`). La web y la app piden el mensaje ya hecho a la API: nadie lo recalcula ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)).
- **Mensaje:** con algo vencido, «Hola, Marta. Le escribimos de [negocio]. Tiene un saldo de $250.000; $80.000 están vencidos desde el 12 de diciembre.»; sin nada vencido, «… Tiene un saldo de $170.000; el próximo pago vence el 2 de enero.»; sin ningún vencimiento, solo el saldo. Las cifras son las que ve quien cobra: el administrador, solo su tienda. «Desde» es el vencimiento más viejo de lo vencido y «próximo pago» el más cercano de lo demás.
- **Celular:** de 10 dígitos y que empiece por 3; se le quitan espacios y signos y lleva el indicativo 57 (`+57 300 482 1937` y `0057 300…` también valen). Sin un celular válido no hay botón y la cuenta pide agregarlo en la ficha (el propietario tiene el enlace «Editar cliente»). «Sin cliente» y un cliente sin saldo en lo que se ve no tienen botón.
- **Advertencias, sin bloquear** (Ley 2300 de 2023): fuera de lunes a viernes de 7:00 a. m. a 7:00 p. m. (el 7:00 p. m. ya es tarde) y sábados de 8:00 a. m. a 3:00 p. m.; domingos; festivos de Colombia (`colombianHolidays`: fijos, los trasladados al lunes de la ley Emiliani y los de Semana Santa por la Pascua); y un segundo mensaje a ese cliente el mismo día de Colombia, con la hora y quién lo abrió. Pueden salir varias a la vez. El botón pasa a «Abrir de todos modos».
- **Qué se guarda:** una fila en `customer_collection_contacts` por cada vez que se abre (organización, cliente, quién, cuándo y el día de Colombia). Nunca el texto ni si se envió. Cuenta por cliente y no por persona: lo que abrió el administrador advierte al propietario. Cada una queda en la Bitácora como `customer_collection.opened` (tema Ventas) sobre el cliente.

### API (WhatsApp)

- `GET /api/v1/accounts-receivable/customers/{id}/collection-message`, cualquier miembro: `{ customer, unavailable, phone, phoneLabel, message, url, warnings }`. `unavailable` es `NO_PHONE` o `NO_BALANCE` (entonces no hay mensaje); cada advertencia trae `kind` (`SUNDAY`, `HOLIDAY`, `OUT_OF_HOURS`, `ALREADY_OPENED`), `title` y `detail`. Es una lectura. 404 con un cliente de otro negocio.
- `POST /api/v1/accounts-receivable/customers/{id}/collection-message/opened`: registra que se abrió; 201 con `openedAt`; 409 si no hay celular válido o saldo; 404 con un cliente ajeno. Sin `Idempotency-Key`, excepción escrita en el [ADR 0003](../../adr/0003-idempotencia-de-las-escrituras.md): repetirlo solo suma otro registro del mismo día y no cambia ninguna cifra.

### Web (WhatsApp)

«Cobrar por WhatsApp» arriba a la derecha de la cuenta. El diálogo muestra las advertencias, «Para» con el celular, el mensaje y «Lo puedes cambiar en WhatsApp antes de enviarlo. POS no envía nada.». «Abrir WhatsApp» abre la pestaña y después anota que se abrió; si el anotado falla, avisa pero WhatsApp ya está abierto. La pantalla pide el mensaje al cargar (para saber si hay botón) y el diálogo lo vuelve a pedir al abrirse, para que la hora y el «ya se abrió» sean de ese momento.

## Cuentas por cobrar en la app (#907)

- **Dónde:** «Cuentas por cobrar» en Más, para el propietario y el administrador (`src/features/accounts-receivable/`, rutas `src/app/accounts-receivable/`). La app solo pinta lo que trae `GET /accounts-receivable`, `/customers/{id}` y `/without-customer`: no suma, no ordena y no decide qué está vencido ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md), [ADR 0053](../../adr/README.md)).
- **Lista:** las tres cifras arriba, el buscador (la API busca por nombre, documento o teléfono; las cifras no cambian), el selector de tienda solo para el propietario, «Todos» y «Vencidos» (que solo deja las filas con algo vencido) y una fila por cliente en el orden de la API: nombre, saldo, «Desde el 12 dic · 3 ventas» y el chip «Vencido». «Sin cliente» y los desactivados con saldo salen igual que en la web. Al administrador le dice «Ves solo lo que deben en <tienda>» y no se le pide ninguna otra tienda.
- **Cuenta:** el saldo con «Vencido» y «Próximos 7 días», lo que debe (ventas y saldos iniciales, con su estado) y los abonos. Una venta o un abono abre la venta; un saldo inicial abre su pantalla (#908). «Sin cliente» no tiene abono repartido: son personas distintas.
- **Ficha del cliente:** la tarjeta «Saldo por cobrar» ya no viene de `GET /customers/{id}/balance`, que solo cuenta ventas, sino de la cuenta, así que suma los saldos iniciales como la ficha web; «Ver cuenta» abre la cuenta y las ventas y abonos se ven allí.
- **Excel, la tarjeta de Inicio y WhatsApp** de la app son #910 (más abajo); la pestaña «Perdidos» del Design es del spec #894.


## Abono repartido en la app (#908)

- **Dónde:** el botón «Recibir abono» de la cuenta de un cliente (`split-abono-sheet.tsx`), para el propietario y el administrador. No sale en «Sin cliente» (cada venta se abona sola) ni si el cliente no debe nada.
- **Qué ve quien cobra:** «Monto que entregó» con «Marta te debe $ X», el medio de pago (Efectivo por defecto, sin Crédito), «Entra en tu turno: Caja 1 · Tienda Centro.» y «Así se reparte» con cada venta o saldo inicial, lo que se abona y lo que queda. El reparto es el de `GET /accounts-receivable/customers/{id}/payment-allocation` (la app no lo calcula); el administrador ve su tienda y el tope «En Tienda Centro Marta debe $ 130.000. Escribe $ 130.000 o menos.».
- **Guardar:** `POST /accounts-receivable/customers/{id}/payments` con el reparto visto y una `Idempotency-Key`. Si no hubo respuesta, la hoja se bloquea, avisa «No sabemos si el abono quedó» y «Reintentar» manda la misma clave y el mismo cuerpo ([ADR 0051](../../adr/0051-la-app-conserva-el-intento-mientras-no-sabe-si-se-guardo.md)). Si el reparto cambió (409) no se guardó nada: muestra el nuevo con el mismo monto y «Confirmar». Sin turno abierto o con el turno en cierre lo dice y «Abrir turno» lleva a Turno.
- **Saldo inicial:** su pantalla (`accounts-receivable/opening/[id]`) muestra tienda, monto, vencimiento, lo que falta, nota y quién lo anotó, y sus abonos con editar y borrar mientras el turno siga abierto (el motivo de `lockReason` cuando no se puede) y «Recibir abono» directo al saldo, sin pasar de lo que falta. Editar o borrar el saldo inicial y crearlo van en #909.

## Saldos iniciales de clientes en la app (#909)

- **Dónde:** «Anotar saldo inicial» al final de Cuentas por cobrar (también cuando nadie debe), solo para el propietario. El administrador no lo ve. Rutas `src/app/accounts-receivable/opening/` (`new` y `[id]/edit`; el detalle `[id]` es el de #908) y lógica en `src/features/accounts-receivable/opening-balance*.ts`.
- **Formulario:** Cliente, Tienda, Monto, Vence y Nota. El vencimiento se escribe como DD/MM/AAAA, puede ser pasado y entonces dice «Ya pasó: saldrá vencido desde el 10 dic.». El cliente se busca por nombre, documento o teléfono (también desactivados); si no existe, «Crear cliente «Pedro»» abre Nombre, Documento y Celular en el mismo formulario y el botón pasa a «Crear cliente y guardar». El cliente nuevo viaja en el mismo `POST` y lo crea la API en la misma transacción, así que un reintento no deja un cliente suelto. Con una sola tienda queda escogida.
- **Reintento sin duplicar:** el `POST` lleva `Idempotency-Key`, que se congela al fallar sin respuesta ([ADR 0051](../../adr/README.md)): el formulario se bloquea, avisa «No sabemos si quedó guardado» y «Reintentar» repite la misma clave. Salir mientras se duda pide confirmar. Un rechazo de la API (4xx) muestra el motivo y deja corregir.
- **Detalle (el de #908, con Editar y Borrar):** «Editar» (arriba) y «Borrar saldo inicial» solo salen al propietario y solo si `canChange` (sin abonos); con abonos dice «Tiene abonos: ya no se puede editar ni borrar.» y al administrador «Solo el propietario anota, edita o borra saldos iniciales.». Editar manda solo lo que cambió (`PATCH`, sin `Idempotency-Key`); borrar pide confirmar en una hoja («Deja de contar en Cuentas por cobrar… Queda en la Bitácora.») y es lógico (`DELETE`).
- **Después de guardar:** vuelve a la cuenta del cliente con el aviso «Saldo inicial anotado: $ 150.000, vence el 15 ene.» y la lista, la cuenta y la ficha del cliente se vuelven a leer.
- **Pruebas:** `opening-balance.test.ts` (nombre y apellido, documento, errores, cambios, textos) y `opening-balance.test.tsx` con la API simulada (el caso de Carmen, validaciones, cliente nuevo, sin respuesta, rechazo, detalle con y sin abonos, administrador, editar y borrar).
- **Cuando algo falla:** editar compara contra lo que abrió, no contra lo que se relee (si otro cambió el monto, guardar solo la nota no lo devuelve); el 404 al reintentar un borrado cuenta como borrado y sale; la hoja de borrar limpia su error al reabrirse; un 409 (ya tiene abonos) o un fallo de red se muestran y dejan reintentar.

## WhatsApp, Excel y tarjeta de Inicio en la app (#910)

- **WhatsApp:** en la cuenta de un cliente con saldo (propietario y administrador), el botón «WhatsApp» a la izquierda de «Recibir abono» abre la hoja «Cobrar por WhatsApp» (`collection-sheet.tsx`): las advertencias de la API en ámbar (cada una con su título en negrilla), «Para» con el nombre y el celular, el mensaje y «Lo puedes cambiar en WhatsApp antes de enviarlo. POS no envía nada.». El texto, el celular y las advertencias son los de `GET /accounts-receivable/customers/{id}/collection-message`: la app no los arma ni los decide ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)). El botón dice «Abrir WhatsApp» o, con advertencias, «Abrir de todos modos».
- **Abrir:** `Linking.openURL` con `whatsapp://send?phone=<celular>&text=<mensaje>` (el celular y el mensaje son los de la API). Si el teléfono no tiene WhatsApp, la hoja lo dice («WhatsApp no está instalado en este teléfono. Instálalo o copia el mensaje y envíalo por otro medio.») y deja «Copiar mensaje»; en ese caso no se anota nada. Si se abrió, la hoja se cierra, anota `POST .../collection-message/opened` y avisa «Se abrió WhatsApp con el mensaje para Marta.»; si el anotado falla lo dice (el aviso de un segundo mensaje puede faltar) pero WhatsApp ya está abierto.
- **Sin botón:** sin celular válido (`NO_PHONE`) la cuenta dice «Para cobrarle por WhatsApp, agrégale un celular de 10 dígitos en su ficha.» y el propietario tiene «Editar cliente»; sin saldo, «Sin cliente» o un cliente que no debe nada, nada, y ni se pide el mensaje. Si no se pudo preparar, la cuenta lo dice con «Reintentar» y sigue entera. El mensaje se vuelve a pedir cada vez que se abre la hoja, para que el segundo del día salga advertido, y al volver a la pantalla.
- **Excel:** el icono de compartir arriba a la derecha de Cuentas por cobrar (cuando hay clientes con saldo) pide `GET /accounts-receivable/export` y lo comparte con el menú del teléfono (`useExcelExport()`), con el nombre que manda el servidor (`cuentas-por-cobrar-28-dic-2026.xlsx`). El propietario con una tienda escogida manda `storeId`; el administrador no manda nada y el servidor le da la suya. No depende del buscador ni de «Vencidos».
- **Tarjeta de Inicio** (`home-receivable.tsx`): «Cuentas por cobrar» con «Total por cobrar» y «Vencido» (con «N clientes», «contando «Sin cliente»» o «Nada vencido»), de `GET /accounts-receivable`, y abre la pantalla. La ven el propietario (sigue el selector de tienda de Inicio, a diferencia de Cuentas por pagar) y el administrador (su tienda, sin mandar tienda). Sale siempre, también en cero. Mientras llegan las cifras o cambia la tienda muestra la carga (`isPlaceholderData`) y no las de la tienda anterior; si falla, la tarjeta dice «No se pudo cargar lo que te deben.» con «Reintentar» y el resto de Inicio sigue. Se vuelve a pedir al volver a Inicio y al jalar para actualizar.
- **Pruebas:** `collection.test.tsx` (hoja, advertencias, sin WhatsApp, copiar, sin celular, sin saldo, error, administrador y Excel del propietario, con tienda y del administrador) y `home-accounts-receivable.test.tsx` (cifras, singular, Sin cliente, cero, tienda, administrador, carga, error aislado y relectura), con la API simulada.

## Descargar Cuentas por cobrar en Excel (#905)

- **API:** `GET /api/v1/accounts-receivable/export` (cualquier miembro; sin sesión 401) devuelve el `.xlsx` armado en el servidor ([ADR 0067](../../adr/0067-el-excel-se-arma-en-el-servidor.md)) y deja `report.exported` en la Bitácora en la misma operación, con el reporte `receivables.debts` y, si hay tienda, `filters.storeId`; si el registro falla, no hay archivo. Se llama `cuentas-por-cobrar-28-dic-2026.xlsx` (día de Colombia). Es el único Excel que descarga también el administrador: el propietario ve todas las tiendas o la que pida con `storeId` (404 si no es del negocio); el administrador recibe solo la suya aunque pida otra, y su Bitácora anota esa tienda.
- **Filas:** una por venta a crédito o saldo inicial con saldo (las pagadas, anuladas, borradas y los saldos iniciales borrados no salen; el cliente desactivado y «Sin cliente» sí). Columnas: Cliente, Tipo («Venta» o «Saldo inicial»), Número (vacío en un saldo inicial), Tienda, Vencimiento (vacío si la venta no tiene), Total, Abonado, Saldo y Vencido (el saldo si el vencimiento ya pasó en Colombia, y 0 si no). El orden es el de la pantalla: primero el cliente con algo vencido, del vencimiento más viejo al más nuevo, y dentro de cada cliente por vencimiento.
- **Fila Total:** Saldo y Vencido son las cifras de la pantalla (`accountsReceivableOf`); Total y Abonado son la suma de las filas. La prueba de paridad compara la fila Total y la suma de las filas con `GET /accounts-receivable`, sin filtro y con cada tienda.
- **Una sola cuenta:** `getReceivableExportRows` de `@pos/core/accounts-receivable` sale de la misma carga de la pantalla (`loadReceivableDebts`) y toma «Abonado» de esa lectura única, también la de los saldos iniciales (#901); no suma abonos por su cuenta.
- **La búsqueda no filtra el archivo:** el Excel respeta la tienda pero no el cuadro de búsqueda, porque el Total de la pantalla tampoco cambia al buscar y las filas deben sumar ese Total.
- **Web:** en Cuentas por cobrar, el botón «Descargar Excel» (a la izquierda de «Anotar saldo inicial», lo ven el propietario y el administrador cuando hay saldo) pasa a «Preparando Excel…» con un indicador y al terminar avisa «Se descargó cuentas-por-cobrar-28-dic-2026.xlsx: una fila por venta o saldo inicial con saldo, y el total.». El propietario con una tienda escogida descarga solo esa tienda.
- **Pruebas:** `accounts-receivable-excel.db.test.ts` contra Postgres (cifras exactas, tipos de celda, paridad, filtro de tienda, administrador de cada tienda, saldo inicial con abono, otra organización, Bitácora, 401 y contrato) y un P0 de la web que descarga el archivo como propietario y como administrador.

### Consultar con el asistente (#906)

- **Herramienta `cuentas_por_cobrar`** (alcance Consultar, propietario y administrador): da el total por cobrar, lo vencido (y cuántos clientes), los próximos 7 días y los clientes con saldo, primero los que tienen algo vencido, con las cifras de `GET /api/v1/accounts-receivable` (`getAccountsReceivable` de `@pos/core/accounts-receivable`; el asistente no suma nada). Con `search` filtra las filas por nombre, documento o teléfono y el resumen no cambia. Pagina con `limit` (10, máx. 20) y `cursor`.
- **El administrador** recibe solo lo de su tienda (`saleScope` del núcleo), con el nombre de la tienda en la respuesta; el propietario, todas.
- **`detalle_cliente`** (la consulta del saldo de un cliente) ahora sale de `getCustomerAccount` (`@pos/core/customer-account`): suma sus saldos iniciales y trae cada línea con `kind` (`SALE` u `OPENING_BALANCE`), y sus abonos también los de saldos iniciales (`saleNumber` vacío). El saldo es el mismo de su fila en Cuentas por cobrar.
- **Solo lectura:** no reparte abonos ni crea saldos iniciales. La descripción de la herramienta y su respuesta lo dicen, y mandan a Cuentas por cobrar de POS; con Operar siguen sin existir esas herramientas.
- **Pruebas:** `pos-system-server/src/assistant/accounts-receivable.db.test.ts` contra Postgres con propietario y administrador: cifras exactas, paridad con la API, tienda, búsqueda, cursor, saldos iniciales con abono, otra organización y negocio sin deudas.

### Pendiente en otros tickets del spec #893

El Aviso de vencimientos ya suma los saldos iniciales (#902) y su botón abre esta pantalla. El asistente ya consulta (#906, abajo); el abono repartido de la app es #908, los saldos iniciales en la app son #909 y WhatsApp, el Excel y la tarjeta de Inicio en la app son #910.
