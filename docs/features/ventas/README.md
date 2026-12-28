# Ventas

**Objetivo:** vender desde la web y desde la app con las mismas reglas, que viven
una sola vez en el núcleo (ADR 0002). Spec 4 de la migración a una API (#317).

**Fecha:** 2026-12-10 · **Estado:** crear venta (#325), lista y detalle (#322),
anular (#324) y abonos con el saldo por cobrar del cliente (#323) implementados.
Venta pendiente de aprobación (spec #318): enviar, ver y retirar (#326), la bandeja del
propietario con aprobar y rechazar (#327), cancelar al cerrar el turno (#329) y el
popup del propietario (#328) implementados.

## Crear venta

El caso de uso es `createSale` de `@pos/core/sales`. La web (`createSaleForActor`,
server action `createSale`) y la API (`POST /api/v1/sales`) lo llaman dentro de una
transacción; la API, además, dentro de `runIdempotent()` con la `Idempotency-Key`
(ADR 0003).

Reglas que no cambian:

- Toda venta pertenece a un turno abierto de quien la registra (ADR 0001), en una
  caja de la tienda de la venta. Sin turno abierto: 409 «No tienes un turno abierto
  en esta tienda. Abre un turno para vender». Con el turno en cierre: 409 «Este
  turno está en cierre».
- El administrador vende solo en su tienda (sin tienda asignada, 403) y a precio de
  lista: si envía otro precio es porque cambió mientras armaba la venta, 403 «El
  precio de … cambió. Recarga la venta». El propietario cambia el precio de una
  línea y el cambio queda auditado: la rebaja como `sale.discount_applied` y el
  alza como `sale.price_raised`.
- Productos, unidades de medida, medios de pago, vendedor y cliente son de la
  organización y están activos.
- El stock se comprueba y se descuenta dentro de la transacción, con los productos
  bloqueados en orden: de dos ventas a la vez sobre la última unidad solo pasa una.
  Sin stock suficiente, 409 con `shortages`: por producto, cuánto pide la venta y
  cuánto hay. La web lo sigue respondiendo como 400 con `stockShortages`.
- El número es el siguiente del consecutivo de la tienda; una venta rechazada no
  consume número.
- Una venta con fecha anterior (solo web y API; la app vende con la fecha de hoy)
  registra sus pagos con esa fecha (#198).

Reglas nuevas (#325), en la web y en la API:

- Una venta pagada lleva pagos que suman exactamente el total. Se rechaza la
  pagada sin pagos, que antes se aceptaba (la venta rápida ya envía su pago en
  efectivo).
- Una venta a crédito (`PENDING` en la base, `CREDIT` en la API) exige cliente y
  fecha de vencimiento (#885: también al enviarla a aprobación, al aprobar la
  propia sin stock y desde el asistente; 422 «La venta a crédito necesita un
  cliente: escoge a quién se le vende»). Las anteriores sin cliente se ven,
  reciben abonos y se anulan, y la pendiente vieja sin cliente se aprueba como
  estaba. Puede llevar un pago inicial, nunca más que el total. Si el pago
  cubre el total, se guarda pagada: una venta a crédito siempre tiene saldo (#366).
- El medio de pago «Crédito» se rechaza con 422: el crédito se expresa con el estado
  de la venta. La nueva venta de la web ya no lo ofrece. Las ventas antiguas con ese
  medio no se tocan.

Todas las comprobaciones son lecturas que corren antes de la primera escritura, así
que un rechazo nunca sigue a un error de PostgreSQL dentro de la transacción de la
idempotencia.

## En la API

`POST /api/v1/sales` vende en la tienda del turno abierto de quien llama: no recibe
la tienda. La respuesta (`Sale`) trae número, estado (`PAID`, `CREDIT` o
`CANCELLED`; el `OVERDUE` antiguo sale como `CREDIT`), `overdue` calculado con la
fecha de vencimiento, total, `paid`, `balance` (saldo por cobrar), productos y pagos
con el turno donde entró cada uno. Detalle de errores en
`pos-system-server/README.md`.

## Lista y detalle (#322)

Las consultas viven en `@pos/core/sale-queries`. La web las usa para su tabla y su
detalle (`findSales`, `findSaleRecord`); la API, `listSales` y `findSale`.
`findSales` y `listSales` comparten la paginación por cursor: de la más reciente a
la más antigua por fecha de venta. La tabla de la web trae 50 ventas y "Cargar más
ventas" pide las siguientes, hasta llegar a todas (#370).

- El administrador solo ve las ventas de su tienda (sin tienda asignada, 403); el
  propietario, las de todas. Ninguna organización ve las de otra.
- `GET /api/v1/sales`: de la más reciente a la más antigua por fecha de venta,
  paginada por cursor. Filtros: `from` y `to` (días de Colombia, ambos incluidos),
  `status` y `storeId`. El administrador que pide otra tienda recibe 403.
- `status`: `PAID` pagadas, `CREDIT` a crédito (incluye las vencidas), `OVERDUE`
  vencidas y `CANCELLED` anuladas.
- **Vencida** no es un estado que alguien ponga: es una venta a crédito con saldo
  por cobrar cuya fecha de vencimiento es un día ya pasado. La que vence hoy no está
  vencida.
- La regla está una sola vez en el núcleo (`overdueWhere` para filtrar e
  `isOverdue` para marcar) y la usan la web, la API y la app (#366). En la web, el
  filtro Pendiente trae todas las ventas a crédito, incluidas las vencidas, y la
  insignia Vencida sale de ese cálculo, no del estado guardado.
- El filtro no compara pagos: se apoya en que el estado a crédito implica saldo. La
  migración `20261210000000_credit_collected_is_paid` dejó pagadas las ventas
  antiguas ya cobradas completas.
- `GET /api/v1/sales/{id}`: productos, pagos, saldo por cobrar, vendedor, cliente y
  quién la registró. Una venta de otra tienda (para el administrador) o de otra
  organización es 404.

## Abonos (#323)

Los casos de uso viven en `@pos/core/sale-payments`: la web (server actions de
`sale-payment`) y la API los llaman dentro de una transacción; la API, además, con
`Idempotency-Key`.

- Un abono es un pago sobre una venta a crédito. Nunca supera el saldo por cobrar
  (422), y el que lo completa deja la venta pagada. Dos abonos a la vez no cobran de
  más: la venta se bloquea.
- Cuenta en el turno abierto de quien lo registra, aunque la venta sea de otro turno
  o de otra tienda (el propietario). Sin turno abierto o con el turno en cierre, 409.
- El medio «Crédito» se rechaza. Un pago antiguo con ese medio no cuenta como
  cobrado: ni en el saldo ni para dejar la venta pagada, y no se edita (422).
- El administrador solo abona ventas de su tienda (403).
- Editar y borrar (`PATCH` y `DELETE /api/v1/sales/{id}/payments/{paymentId}`, y la
  web): solo con el turno del abono abierto (en cierre o cerrado, 409) y el
  administrador solo en su propio turno (403). Borrar es lógico; si la venta estaba
  pagada, vuelve a deber.
- Una venta sin fecha de vencimiento (nació pagada) no puede quedar con saldo:
  borrar su pago o bajarle el monto es 422; para deshacerla se anula.

## Saldo por cobrar del cliente (#323)

`GET /api/v1/customers/{id}/balance` (`@pos/core/customer-balance`):

- `balance`: la suma de los saldos de sus ventas a crédito. No hay cuenta corriente.
- `sales`: las ventas a crédito con saldo, de la que vence primero a la última, con
  las vencidas marcadas.
- `payments`: los últimos 50 abonos a sus ventas a crédito, también a las ya
  saldadas y contando el pago inicial.
- El propietario ve las de todas las tiendas; el administrador, solo las de la suya,
  así que su saldo es lo que el cliente debe en esa tienda.

## Anular (#324)

El caso de uso es `cancelSale` de `@pos/core/sale-cancel`. La web
(`cancelSaleForActor`, server action `cancelSale`) y la API
(`POST /api/v1/sales/{id}/cancel`, con `Idempotency-Key`) lo llaman dentro de una
transacción. La anulación es siempre de la venta completa.

- El propietario anula cualquier venta. El administrador, solo las de su tienda y
  de su propio turno sin cerrar (403 si el turno es ajeno o ya cerró).
- Si el turno de la venta o el de alguno de sus cobros está en cierre, nadie la
  anula (409), tampoco el propietario ni aunque el cobro no haya sido en efectivo.
- Cada producto vuelve al inventario, con su movimiento de entrada.
- El efectivo cobrado en turnos abiertos deja de contar en su efectivo esperado. El
  cobrado en turnos cerrados sale como **devolución** del turno abierto de quien
  anula; el turno cerrado no cambia (ADR 0001). Los abonos en efectivo cuentan
  igual que el pago de la venta. El detalle (`GET /api/v1/sales/{id}`) dice cuánto
  sería en `cashInClosedShifts`.
- 409 si la venta ya está anulada, si hace falta un turno abierto para la
  devolución (también cuando la venta es de un turno cerrado y no tuvo efectivo) o
  si hay un turno implicado en cierre.
- Queda en la auditoría (`sale.cancelled`) y el motivo se añade a las notas de la
  venta como `CANCELADO: …`. La API lo exige (hasta 500 caracteres); la web lo
  sigue dejando opcional.

## Venta pendiente de aprobación (#326, spec #318)

Un administrador que vende más unidades de las que hay en stock ya no queda
bloqueado: envía la venta al propietario. Vive en `@pos/core/pending-sales`.

- **Modelo** (`pending_sales`, `pending_sale_items`, `pending_sale_payments`,
  migración `20261211000000_pending_sales`, solo aditiva): la venta, sus líneas y
  sus pagos propuestos, en el turno de quien la pidió. Estado `PENDING`,
  `APPROVED`, `REJECTED` o `CANCELLED`; `resolvedBy`, `resolvedAt` y `reason`
  dicen quién la cerró, cuándo y por qué; `saleId` es la venta que se registra al
  aprobarla (#327). FK compuestas por organización y RLS en las tres tablas.
- **Enviar** (`requestSaleApproval`): solo un administrador (403 para el
  propietario, que aprueba en el momento, #328), con las mismas reglas de crear
  venta (`checkSale` de `sales.ts`: tienda, cliente, productos, precio de lista,
  pagos, vendedor y turno abierto, no en cierre) y solo si algo falta: con stock
  suficiente responde 409 «Hay stock suficiente: registra la venta sin pedir
  aprobación». No numera, no descuenta stock, no registra cobros. Sin fecha: la
  venta toma la de su aprobación.
- **Ver**: el administrador, solo las que pidió; el propietario, todas las de su
  organización. Cada una trae lo que falta ahora por producto (`shortages`)
  mientras sigue pendiente.
- **Retirar** (`withdrawPendingSale`): solo quien la pidió (403 para el
  propietario, 404 para otro administrador) y mientras está pendiente (409 si
  no). Queda cancelada con el motivo «Retirada por quien la pidió».
- **Cierre del turno** (#329, `cancelShiftPendingSales`): cerrar el turno, con el
  cierre normal o el forzado, cancela sus pendientes con el motivo «Turno cerrado
  sin aprobación», en la misma transacción; quien cierra queda en `resolvedBy`.
  Registrar el conteo (turno en cierre) todavía no las cancela. La respuesta del
  cierre dice cuántas (`cancelledPendingSales`) y la web y la app lo avisan:
  «Se cancelaron N ventas pendientes de aprobación».
- **Auditoría:** `sale.approval_requested` (quién pidió, total y lo que faltaba),
  `sale.approval_withdrawn` y `sale.approval_cancelled` (por el cierre).
- **API:** `POST /api/v1/pending-sales` (el mismo cuerpo que `POST /sales`, sin
  `saleDate`), `GET /api/v1/pending-sales` (paginada, filtro `status`),
  `GET /api/v1/pending-sales/{id}` y `POST /api/v1/pending-sales/{id}/withdraw`,
  con `Idempotency-Key` en las escrituras.
- **Web:** en Nueva venta el administrador agrega productos sin stock y pasa del
  stock; cada línea dice lo que falta («Faltan 2 (quedan 1)») y el botón pasa a
  «Enviar para aprobación». Sobre la lista de ventas, la tarjeta «Ventas
  pendientes de aprobación» muestra las suyas con su estado, el detalle y
  «Retirar solicitud».
- **App:** lo mismo en la pestaña Vender y en «Ver ventas», con el detalle en
  `src/app/pending-sales/[id].tsx`.

## Ventas por aprobar (#327)

La bandeja del propietario. Contar, aprobar y rechazar son solo suyos (403 para el
administrador) y viven en `@pos/core/pending-sales`.

- **Aprobar** (`approvePendingSale`), en una sola transacción:
  - El turno de quien la pidió debe estar abierto: en cierre o cerrado, 409.
  - La venta se registra completa, con la fecha de la aprobación, a nombre de quien
    la pidió y en su turno: sus pagos cuentan en el efectivo esperado de ese turno.
    Valen los precios y pagos propuestos; no se vuelven a validar. Un producto
    borrado mientras esperaba impide aprobar (409): se rechaza.
  - Por cada producto, una **Entrada automática por venta sin stock** solo por lo
    que falte con el stock de ese momento (ninguna si ya alcanza): un movimiento de
    entrada con ese motivo y la venta como referencia, que la web no deja editar ni
    eliminar.
  - La venta queda **Aprobada sin stock** (`approvedWithoutStock` en la API; es la
    venta que tiene una pendiente enlazada, sin columna nueva).
- **Rechazar** (`rejectPendingSale`): no registra nada, esté como esté el turno.
  Quien la pidió la ve «Rechazada por el propietario».
- Aprobar o rechazar dos veces, o a la vez, no duplica: la pendiente se bloquea y la
  segunda recibe 409.
- **Auditoría:** `sale.approval_approved` (venta, total y entradas creadas) y
  `sale.approval_rejected`, con quién y cuándo.
- **API:** `GET /api/v1/pending-sales/count`, `POST /api/v1/pending-sales/{id}/approve`
  y `/reject`, con `Idempotency-Key`. La bandeja usa la lista con `status=PENDING`.
- **Web:** `/dashboard/pending-sales`, en el menú con su contador, solo para el
  propietario. **App:** botón «Ventas por aprobar» en la pestaña Vender y contador en
  esa pestaña; cada venta se aprueba o rechaza desde su detalle. Las dos preguntan
  cada 15 s.

## El propietario vende sin stock (#328)

Su venta no espera a nadie: la aprueba en el momento.

- `POST /api/v1/sales` sin aprobación explícita responde 409 con `shortages`, como
  siempre. Con `approveWithoutStock: true`, y su propia `Idempotency-Key`, la
  registra. Un administrador que envía ese campo recibe 403.
- El caso de uso es `createSaleApprovingShortages` de `@pos/core/pending-sales`: las
  reglas de crear venta, la **Entrada automática por venta sin stock** por lo que
  falte en ese momento y un registro en `pending_sales` ya aprobado, con el
  propietario como quien pidió y quien aprobó. Por eso la venta queda **Aprobada
  sin stock** y la auditoría guarda `sale.approval_approved`, como desde la bandeja.
  Si el stock ya alcanza, es una venta normal: sin entrada, registro ni marca.
- **Web** (Nueva venta y Venta rápida) y **app** (Vender): el propietario agrega
  productos sin stock y al cobrar ve el popup «Falta stock para esta venta», con
  cada producto, lo que falta y «Se creará una entrada automática de N unidades
  para poder venderlo». **Aprobar** registra la venta; **Rechazar** vuelve al
  carrito sin registrar nada.
- La Venta rápida del administrador sigue igual: no pasa del stock y, si otra caja
  se lo llevó, baja la cantidad.

## En la app

Desde la pestaña Vender, **Ver ventas** abre la lista
(`pos-system-app/src/features/sales/`) con filtros por estado y fecha (y por tienda
para el propietario con varias), carga al deslizar y las vencidas marcadas. En el
detalle de una venta a crédito se abona (sin turno o con el turno en cierre, dice
por qué no); editar y borrar abonos no está en la app. El detalle de una venta sin
anular tiene **Anular venta**: pide el motivo y, si la respuesta se pierde,
**Reintentar** usa la misma `Idempotency-Key` y **Descartar** vuelve a leer la
venta. El botón se ve para los dos roles;
quién puede lo decide la API y la app muestra su respuesta. Al propietario le avisa
cuánto efectivo sale como devolución, si lo hay.

El detalle de un cliente (pestaña Clientes) muestra su saldo por cobrar, sus ventas a
crédito y sus abonos.

La pestaña **Vender** (`pos-system-app/src/features/sell/`): carrito con la búsqueda
de productos, vendedor obligatorio, cliente opcional, cobro con uno o varios medios
o a crédito con vencimiento. Ver `pos-system-app/README.md`.

## Total vencido por cobrar (#884, spec #882)

- **API:** `GET /api/v1/sales?status=OVERDUE` responde, además de la página, `overdue`: `total` (la suma del saldo de cada venta vencida que cumple los filtros, de **todas** las páginas), `salesCount`, `customersCount` (clientes distintos) y `withoutCustomerCount` (ventas sin cliente). Con cualquier otro estado, o sin estado, `overdue` es `null`. Respeta tienda, cliente, fechas, valor y búsqueda; el administrador solo ve lo de su tienda. Lo calcula `overdueReceivable(db, where, now)` de `@pos/core/sale-queries`, con la misma regla de vencida (`overdueWhere(now)`, `isOverdue(sale, now)`) y el mismo saldo (`balanceOf`: total menos los pagos no borrados que no son del medio Crédito; una anulada no debe nada) de la lista. `now` es el momento a evaluar (por defecto, ahora) y los días son los de Colombia: el aviso por correo (#887) lo reutiliza.
- **Web:** la dirección `/dashboard/sales?status=OVERDUE` abre Ventas con el Estado «Vencida» puesto y los filtros a la vista; era la del botón del correo hasta #902, que lo lleva a Cuentas por cobrar (el filtro «Vencida» no suma los saldos iniciales); la dirección sigue funcionando. Sin sesión, el login (`/auth/login?redirect=…`) conserva la ruta con su filtro y, al entrar, vuelve a esa misma vista (`safeReturnPath` solo acepta rutas de `/dashboard`). Con «Vencida» la tarjeta «Vencido por cobrar» va entre los filtros y la tabla: el total, «N ventas de M clientes y K sin cliente» y, en cada fila, «Debe $X · venció el D mes». Estados: cargando, sin vencidas («Nada vencido por cobrar con estos filtros.») y error con «Reintentar». El administrador ve «Vencido por cobrar en <su tienda>» y no tiene el filtro de tienda.
- **App (#886):** en Ventas, al elegir el chip «Vencidas» aparece la tarjeta «Vencido por cobrar» bajo los filtros, con el `overdue` de la primera página de `GET /sales` (la app no suma nada): el total, «N ventas de M clientes y K sin cliente» y la explicación. El propietario que elige una tienda ve su nombre en el conteo; el administrador ve «Vencido por cobrar en <su tienda>». Cambia con tienda y fechas, no aparece con otro estado. Cargando muestra un placeholder (no el total anterior); sin vencidas dice «Nada vencido por cobrar con estos filtros.»; si el total no se puede recalcular pero hay lista, «No se pudo calcular el total vencido. La lista sí está al día.» con «Reintentar» (sin el aviso de lista duplicado); si falla «cargar más», el total no cambia; si no carga ni la lista, solo sale el aviso de la lista. Un abono, una anulación o editar un abono ya invalidan `['sales']`, así que el total se vuelve a leer. Sin cambio de contrato ni de servidor.
- **Pendiente:** el correo es #887.
