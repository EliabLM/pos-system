# Cuentas por pagar

Lo que el negocio les debe a sus proveedores por mercancía (GLOSSARY.md: «Cuentas por pagar», «Saldo por pagar», «Pago a proveedor», «Anticipo»). Lo maneja solo el propietario y no pasa por la caja ni por un turno ([ADR 0070](../../adr/0070-el-saldo-por-pagar-es-de-cada-compra-y-no-pasa-por-la-caja.md)). Spec #761.

## Qué hay (#763)

- **Base:** tabla `supplier_payments` (fecha, monto, medio de pago, nota, proveedor y compra), con RLS, llaves compuestas por organización, borrado lógico y `CHECK` de monto mayor que 0. `purchase_id` admite nulo y un `CHECK (num_nonnulls(purchase_id) = 1)` exige la compra; como el saldo inicial (#767) es también una fila de `purchases`, el `CHECK` no cambió. `purchases.payments_tracked` dice si la compra lleva datos de pago.
- **Migración `20261224120000_supplier_payments`:** las compras ya recibidas quedan con `payments_tracked = false` («Sin datos de pago»): no suman a lo que se debe y no se crean pagos ni deudas. Las pendientes y las que se reciban desde ahora llevan datos de pago. No cambia el `updated_at` de las compras viejas.
- **Núcleo:** `@pos/core/purchase-payable` calcula, en un solo lugar, lo pagado, el saldo por pagar y el estado de pago de una compra ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)); no se guarda. `@pos/core/supplier-payments` registra el pago (`recordPurchasePayment`) con su registro en la Bitácora (`supplier_payment.created`) en la misma transacción.
- **API:** `POST /api/v1/purchases/{id}/payments` con `Idempotency-Key` (`{ paymentDate?, amount, paymentMethodId, notes? }`; 201 con `{ payment, purchase }`). El detalle y la lista de compras traen `paid`, `balance` y `paymentStatus` (`PAID`, `OWING`, `NO_PAYMENT_DATA`, o `null` en una pendiente o cancelada); el detalle, también `payments`. La lista filtra con `paymentStatus`. Solo el propietario: el administrador recibe 403.
- **Web:** el número de una compra abre su detalle (`/dashboard/purchases/[id]`): pagos (o anticipos, si está pendiente), productos, el recuadro Saldo (total, pagado y saldo por pagar) y el de la compra con su estado. «Registrar pago» abre un diálogo con monto, fecha (hoy por defecto, nunca futura), medio de pago (activos, sin los de crédito) y nota, y recuerda que el pago no toca la caja. La lista muestra el estado Pendiente, Pagada, Con saldo, Sin datos de pago o Cancelada, y los filtros Todas, Pendientes y Con saldo. Cancelar una compra con anticipos avisa que primero hay que borrarlos.

## Reglas al registrar un pago

| Regla | Respuesta |
| --- | --- |
| Monto mayor que 0, con dos decimales como mucho | 422 «El monto debe ser mayor a 0» |
| Una compra recibida: el monto no supera el saldo por pagar | 422 «El pago supera el saldo por pagar de la compra: $ …» |
| Una compra pendiente acepta anticipos hasta el total menos los anticipos | 422 «El anticipo supera lo que falta por pagar de la compra: $ …» |
| Fecha no futura en hora de Colombia | 422 «La fecha del pago no puede ser futura» |
| Medio de pago activo y no de tipo crédito | 422 «El medio de pago no existe o está inactivo» · «Un pago a proveedor no se hace a crédito» |
| Compra cancelada o «Sin datos de pago» | 409 |
| Compra borrada o de otra organización | 404 |

- Al recibir una compra con anticipos, su saldo por pagar ya los descuenta.
- Cancelar una compra con pagos responde 409 «La compra tiene pagos registrados. Para cancelarla, primero borra sus pagos».
- Se le paga también a un proveedor desactivado.
- El pago no cambia el turno, el efectivo esperado ni el arqueo. Si el efectivo salió del cajón, se registra además un Retiro.
- Dos pagos a la vez no superan el saldo: el pago bloquea la compra antes de leer lo pagado ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)).

## Editar y borrar un pago (#764)

- **API:** `PATCH /api/v1/purchases/{id}/payments/{paymentId}` (`{ paymentDate?, amount?, paymentMethodId?, notes? }`, 200 con `{ payment, purchase }`) y `DELETE` en la misma ruta (200 con la compra y su saldo nuevo). Sin `Idempotency-Key`: repetir una edición deja lo mismo y repetir un borrado responde 404. Solo el propietario.
- **Editar valida solo lo que cambia** ([ADR 0063](../../adr/0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)): el pago conserva su medio aunque ya esté inactivo, y una fecha anterior que no se toca no se vuelve a validar. El monto nuevo llega hasta el saldo por pagar más el propio pago (en una pendiente, hasta el total menos los demás anticipos); más es 422 con el mismo mensaje de registrar.
- **Borrar** es lógico (`is_deleted`, `deleted_at`): el pago deja de contar y el saldo vuelve de inmediato. Con sus anticipos borrados, una compra pendiente ya se puede cancelar.
- **Bloqueos ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)):** editar y borrar bloquean la compra antes de leer lo pagado, igual que registrar; una edición y un pago nuevo a la vez nunca pasan del saldo.
- **Bitácora:** `supplier_payment.updated` guarda solo lo que cambió, con su valor anterior y el nuevo, y no escribe nada si no cambió nada; `supplier_payment.deleted` guarda cómo estaba (compra, proveedor, fecha, monto, medio, nota). El enlace de la entrada abre el detalle de la compra (`/dashboard/purchases/[id]`).
- **Monto exacto:** los dos decimales se comprueban sobre el texto del número, sin tolerancia de coma flotante: $ 9.000.000.000,12 se acepta y $ 9.000.000.000,125 se rechaza.
- **Web:** en el detalle de la compra, cada pago trae lápiz y papelera. El lápiz abre «Editar pago» (monto con su máximo, fecha, medio, nota y «Borrar pago»); borrar pide confirmación con el saldo al que vuelve la compra.

## Entradas y salidas de dinero (#771)

El reporte Flujo de caja pasó a llamarse «Entradas y salidas de dinero» en la web, la app y el Excel (las direcciones no cambian). Cada pago a un proveedor no borrado es una salida en la fecha del pago (día de Colombia), en una línea aparte de los gastos, y el total por medio de pago incluye los dos. El neto es lo que entró menos los gastos y los pagos a proveedores. Al filtrar por tienda no entran los pagos a proveedores y una nota lo dice. Los retiros, los ingresos, las devoluciones y las rebajas no cuentan, y Pérdidas y ganancias no cambia al pagar una compra. Ver [reportes](../reportes/README.md).

## Plan de pagos (#765)

- **Base:** la compra guarda solo la regla del plan: `plan_frequency` (`ONCE`, `WEEKLY`, `BIWEEKLY`, `MONTHLY`), `plan_installment` (nulo en una sola vez), y `plan_first_date`; no guarda cuándo se definió. Un `CHECK` exige todo o nada, y la cuota mayor que 0 salvo en una sola vez. Migración `20261224150000_purchase_payment_plan`.
- **Núcleo:** `@pos/core/payment-plan` calcula las cuotas (`scheduleInstallments`) y lo que cubre cada una (`coverInstallments`); `purchasePayable` lo usa y devuelve, además, `overdue`, `plan`, `installments` y `nextInstallment`. Es el único lugar donde se calculan ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)); la vista previa de la web usa las mismas funciones. `@pos/core/payment-plans` define, cambia y quita el plan con su registro en la Bitácora (`payment_plan.created`, `.updated` y `.removed`, con la regla de antes y la de después).
- **API:** `POST /api/v1/purchases/{id}/payment-plan` (`{ frequency, installmentAmount?, firstDate }`) y `DELETE` en la misma ruta, sin `Idempotency-Key`; 200 con la compra. La lista filtra con `overdue=true`. Guardar el mismo plan otra vez no escribe nada ni deja registro en la Bitácora.
- **Web:** en el detalle, la tarjeta Plan de pagos con sus cuotas (fecha, valor, Pagada, Vencida o Por venir, cuánto le falta, cuándo venció y la última, lo que reste), el botón Definir plan o Cambiar plan y la fila Vencido en el recuadro Saldo. El diálogo Plan de pagos pide frecuencia, valor de la cuota y primera fecha (o la fecha de pago, si es una sola vez), muestra las cuotas antes de guardar y permite quitar el plan. La lista marca Vencida y suma el filtro Vencidas. Al borrar un pago, la confirmación dice qué cuota queda vencida otra vez, calculado con `purchasePayable` sobre la compra sin ese pago.

### Reglas del plan

| Regla | Detalle |
| --- | --- |
| Cuotas | El valor de la cuota hasta cubrir el saldo; la última es lo que reste. Como mucho 120 (422 «El plan no puede tener más de 120 cuotas: sube el valor de la cuota»). |
| Frecuencia | Una sola vez: todo el saldo en una fecha. Semanal: 7 días. Quincenal: 15 días. Mensual: el mismo día de cada mes; si el mes no lo tiene, el último (31 ene → 28 feb → 31 mar). |
| Primera fecha | Puede ser pasada, para seguir un acuerdo que ya empezó. |
| Qué cubre | Lo decide la fecha de cada pago, no cuándo se anotó. Los pagos con fecha anterior a la primera cuota bajan lo que reparten las cuotas. Los de ese día en adelante cubren cuotas en orden, la más vieja primero: con cuotas de $ 600.000, pagar $ 400.000 deja $ 200.000 por cubrir en la primera y pagar $ 800.000 adelanta $ 200.000 de la segunda. Da lo mismo anotar el plan antes o después de los pagos. Si cambia un pago anterior a la primera cuota, cambian las últimas cuotas. |
| Vencida | Una cuota sin cubrir vence al terminar su día en Colombia. Sin plan, una compra nunca sale vencida. Se calcula; no se guarda. |
| Cambiar | Un plan nuevo reemplaza al anterior y se calcula igual, con sus fechas. Guardar el mismo plan no cambia nada. |
| Cuándo no | Una compra pendiente (409: el plan se define al recibirla, #766, con el cuerpo de la recepción), cancelada, pagada o sin datos de pago. |
| Quién | Solo el propietario: el administrador recibe 403. Otra organización: 404. |

## Decir cómo se paga al recibir (#766)

- **API:** `POST /api/v1/purchases/{id}/receive` acepta un cuerpo opcional `{ payment?: { paymentMethodId, amount? }, plan?: { frequency, installmentAmount?, firstDate } }`. `payment` sin `amount` es «Pagada completa»: paga todo lo que falta después de los anticipos, con fecha de hoy; con `amount` es el pago inicial de «Queda debiendo». El `plan` cubre lo que queda después del pago. Sin cuerpo, o con `{}`, la compra queda debiendo lo que falta, sin plan: es lo que envía una versión anterior de la app. El cuerpo no admite campos de más (422).
- **Una sola transacción:** `receivePurchase` bloquea la compra, lee lo anticipado, mueve stock y costo promedio como siempre y, después, registra el pago con `recordPurchasePayment` y el plan con `setPurchasePaymentPlan`; si cualquiera falla, no queda la recepción, ni el stock, ni el pago, ni el plan. Cada uno deja su registro en la Bitácora (`purchase.received`, `supplier_payment.created`, `payment_plan.created`). Con `Idempotency-Key`, el cuerpo entra en la huella: repetir la misma petición no duplica nada, y la misma clave con otro pago es 422.
- **Reglas:** el pago no pasa de lo que falta (422 «El pago supera el saldo por pagar de la compra: $ …»); medio de pago activo y no de crédito; con los anticipos cubriendo el total, un `payment` es 422 «Los anticipos ya cubren el total de la compra: no queda nada por pagar» y un `plan` es 409 «La compra ya está pagada: no tiene saldo para un plan» (igual que el endpoint del plan). El stock, el costo promedio y `belowCost` no cambian.
- **Contrato:** el cuerpo es opcional en OpenAPI (`requestBody.required: false`, `bodyOptional` en `defineRoute`), así el cliente tipado puede llamar sin cuerpo.
- **Web:** el diálogo «Recibir Compra» muestra la compra, «Anticipos» y «Falta por pagar», y pregunta «¿Cómo la pagas?». **Pagada completa** pide el medio de pago (efectivo por defecto) y dice «Registra un pago de $ … con fecha de hoy». **Queda debiendo** ofrece «Agregar pago inicial» (monto y medio, sin pasar de lo que falta) y «Plan de pagos» (frecuencia, valor de la cuota y primera fecha), con el resumen «Quedas debiendo $ … en N cuotas». Si los anticipos cubren el total, no pregunta y avisa que queda pagada. Al terminar, el aviso dice qué quedó debiendo (y la primera cuota) y, si hay productos con Precio bajo el costo, sigue el aviso de siempre con «Ver la compra». «Guardar y Recibir» del formulario de compra nueva crea la compra pendiente y abre este mismo diálogo.
- **App:** ver «Decir cómo se paga al recibir en la app (#776)».

## Deudas que ya existían (#767)

- **Saldo inicial:** lo que el negocio ya le debía a un proveedor por mercancía que no está en POS. Es una compra recibida sin productos: `purchases.kind = 'OPENING_BALANCE'`, con su monto en `total` y su día en `purchase_date` y `received_date` (inicio del día en Colombia), número `SALDO-AAAAMMDD-0001`. Así pagos, plan, saldo y vencido salen del mismo núcleo que una compra (`purchase-payable`, `supplier-payments`, `payment-plans`), sin copiarlo. No mueve el stock ni el costo promedio y no cuenta en las estadísticas de compras del proveedor ni en la lista de Compras (`GET /purchases` lo trae solo con `kind=OPENING_BALANCE`).
- **Todavía la debo:** una compra recibida «Sin datos de pago» pasa a `payments_tracked = true` y guarda `owed_marked_at`; desde ahí funciona como cualquier compra con saldo. «Ya no la debo» la devuelve a Sin datos de pago y quita su plan, mientras no tenga pagos. Solo se deshace una compra marcada: una recibida después de Cuentas por pagar no puede volver a Sin datos de pago.
- **Base:** migración `20261224180000_opening_balances`, con el enum `purchase_kind`, las columnas `kind` y `owed_marked_at` y dos `CHECK`: un saldo inicial siempre está recibido, con datos de pago y sin marca; la marca solo existe en una compra recibida con datos de pago. Las compras que ya existían quedan como `PURCHASE` sin marca.
- **Núcleo:** `@pos/core/opening-balances` (`createOpeningBalance`, `updateOpeningBalance`, `deleteOpeningBalance`, `markPurchaseStillOwed`, `undoPurchaseStillOwed`), cada uno con su registro en la Bitácora en la misma transacción: `opening_balance.created`, `.updated` (solo lo que cambió) y `.deleted`, `purchase.still_owed` y `.still_owed_undone`. Todos bloquean la fila de la compra antes de leer lo pagado ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)).
- **API:** `POST /api/v1/opening-balances` (con `Idempotency-Key`, plan opcional en la misma transacción), `PATCH` y `DELETE /api/v1/opening-balances/{id}`, `POST` y `DELETE /api/v1/purchases/{id}/still-owed`. La compra trae `kind`, `stillOwed` y `balanceDate`. Solo el propietario: el administrador recibe 403; otra organización, 404.
- **Proveedor:** uno con compras o saldos iniciales no se borra (los borrados no cuentan): 422 «No se puede eliminar el proveedor porque tiene compras o saldos iniciales registrados. Desactívalo en su lugar.»
- **Bitácora:** el enlace de un registro de un saldo inicial trae `kind: 'OPENING_BALANCE'` y el nombre del proveedor en `label`, en lugar del número `SALDO-…`; la web dice «Ver el saldo inicial». Los diálogos de pago, borrar pago y plan lo nombran «Saldo inicial · fecha».
- **Web:** «Anotar saldo inicial» (monto, fecha, nota y plan opcional) se abre desde la ficha del proveedor con su saldo (#768). El detalle del saldo inicial (`/dashboard/purchases/[id]`) muestra pagos, plan y el recuadro Saldo, con Editar y Borrar (este, sin pagos). Una compra «Sin datos de pago» muestra «¿Ya la pagaste?» con «Todavía la debo» y su confirmación; marcada, el recuadro Compra trae «Ya no la debo» mientras no tenga pagos. «Anotar saldo inicial» vive en la ficha del proveedor con su saldo y en la pantalla de Cuentas por pagar (#768); la ficha de Proveedores ya no trae la sección de saldos iniciales y enlaza a esa ficha.

| Regla | Respuesta |
| --- | --- |
| Monto mayor que 0, con dos decimales como mucho | 422 «El monto debe ser mayor a 0» |
| Fecha no futura en hora de Colombia | 422 «La fecha del saldo inicial no puede ser futura» |
| Editar: el monto no baja de lo ya pagado | 422 «El saldo inicial no puede quedar por debajo de lo ya pagado: $ …» |
| Borrar con pagos | 409 «El saldo inicial tiene pagos registrados. Para borrarlo, primero borra sus pagos» |
| Recibir o cancelar un saldo inicial | 409 |
| Marcar una compra que ya lleva sus pagos | 409 «Esta compra ya lleva sus pagos en POS» |
| Deshacer la marca con pagos | 409 «La compra tiene pagos registrados. Para deshacer la marca, primero borra sus pagos» |

## Rebajas del proveedor (#770)

- **Qué es:** lo que el proveedor descuenta de lo que se le debe (por ejemplo $ 280.000 por 2 pares dañados). Baja el saldo por pagar, pero no es un pago: no cambia el stock, el costo promedio, la caja, el turno ni los reportes de dinero (Entradas y salidas de dinero y Pérdidas y ganancias leen solo pagos, gastos y ventas). Los pares que se devuelven se sacan con una Salida.
- **Base:** tabla `supplier_discounts` (compra, proveedor, día, monto, motivo, quién), con RLS, llaves compuestas por organización (el conteo de `rls-ci.sql` pasó de 30 a 32), borrado lógico y `CHECK` de monto mayor que 0 y motivo no vacío. Migración `20261224210000_supplier_discounts`. Va siempre a una compra o a un saldo inicial, que es otra fila de `purchases`.
- **Núcleo:** `purchasePayable` (`@pos/core/purchase-payable`) resta las rebajas junto con los pagos: saldo = total − pagado − rebajado, y devuelve `discounted`. Es el único lugar donde se calcula ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)). Con plan, la rebaja baja lo que reparten las cuotas, como un pago anterior a la primera cuota: cambian las últimas cuotas, y una rebaja nunca cubre una cuota ni cambia lo vencido. Pagar, editar un pago y definir un plan ya descuentan las rebajas. `@pos/core/supplier-discounts` registra, corrige y borra con su registro en la Bitácora (`supplier_discount.created`, `.updated`, `.deleted`) en la misma transacción.
- **API:** `POST /api/v1/purchases/{id}/discounts` (`{ amount, reason }`, con `Idempotency-Key`; 201 con `{ discount, purchase }`), `PATCH` y `DELETE /api/v1/purchases/{id}/discounts/{discountId}` (sin `Idempotency-Key`). El detalle trae `discounts` y `discounted`; la lista, `discounted`. Solo el propietario: el administrador recibe 403; otra organización, 404.
- **Bloqueos ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)):** registrar, editar y borrar bloquean la compra antes de leer lo pagado y lo rebajado, igual que un pago: un pago y una rebaja a la vez nunca pasan del saldo.
- **Web:** en el detalle (`/dashboard/purchases/[id]`), la tarjeta Rebajas (fecha, motivo, monto, lápiz y papelera) bajo el plan, la fila Rebajas del recuadro Saldo y el diálogo «Registrar rebaja» (monto con el saldo como tope, motivo, y el aviso de que no es un pago).

| Regla | Respuesta |
| --- | --- |
| Monto mayor que 0, con dos decimales como mucho | 422 «El monto debe ser mayor a 0» |
| Motivo obligatorio, de 500 caracteres como mucho | 422 «Escribe el motivo de la rebaja» |
| El monto no supera el saldo por pagar (al editar, el saldo más la propia rebaja) | 422 «La rebaja supera el saldo por pagar de la compra: $ …» |
| Compra pendiente, cancelada o «Sin datos de pago» | 409 |
| Editar una rebaja sin cambios | 422 «Envía lo que quieres cambiar»; con los mismos valores no deja registro |
| Borrar un saldo inicial con rebajas | 409 «El saldo inicial tiene rebajas registradas. Para borrarlo, primero borra sus rebajas» (si también tiene pagos, el mensaje es el de los pagos) |
| Editar un saldo inicial por debajo de lo pagado y rebajado | 422 «El saldo inicial no puede quedar por debajo de lo ya pagado y rebajado: $ …» |
| Deshacer «Todavía la debo» con rebajas | 409 «La compra tiene rebajas registradas. Para deshacer la marca, primero borra sus rebajas» |

- **Día:** la rebaja guarda el día de hoy en Colombia al registrarla (el formulario no lo pide) y no se edita.

## Pantalla de Cuentas por pagar y ficha del proveedor (#768)

- **Núcleo:** `@pos/core/payable-figures` calcula, en un solo lugar y sobre `purchasePayable`, el resumen y la lista de proveedores con saldo (`accountsPayableOf`); `@pos/core/accounts-payable` los lee de la base (`getAccountsPayableSummary`, `listSuppliersWithBalance`, `getSupplierAccount`). Resumen y lista salen de la misma función, así que dan las mismas cifras.
- **Qué suma:** el saldo de las compras recibidas con datos de pago y de los saldos iniciales, de todos los proveedores, también los desactivados. El saldo ya descuenta las rebajas (#770). No suman las compras pendientes (sus anticipos tampoco), las canceladas, las borradas ni las «Sin datos de pago». Un proveedor sin saldo no aparece.
- **Vencido:** la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia; sin plan, nunca. **Próximos 7 días:** lo que falta de las cuotas por venir con vencimiento desde hoy hasta siete días después, ambos incluidos, en días de Colombia; una cuota que vence hoy cuenta aquí y no como vencida, y lo vencido no entra.
- **Orden de la lista:** primero los que tienen algo vencido (más vencido primero), luego por saldo, de mayor a menor, y por nombre. La próxima fecha de un proveedor es su cuota por venir más cercana (con lo que suman las que caen el mismo día); sin cuotas por venir queda vacía.
- **API (solo el propietario; el administrador recibe 403):** `GET /api/v1/accounts-payable` (`total`, `overdue`, `overdueSuppliers`, `suppliers`, `upcoming { amount, count, from, to }` (`count`: cuántas cuotas suman ese monto)), `GET /api/v1/accounts-payable/suppliers` (por páginas con `cursor` y `limit`; cada fila trae proveedor, `balance`, `overdue` y `next`) y `GET /api/v1/suppliers/{id}/accounts-payable` (la ficha: saldo, `debts` con su plan y próxima cuota, `others` y `payments` y `discounts`, las 100 más recientes de cada una). Otra organización o un proveedor que no existe: 404.
- **Tarjeta del Panel (web, #773):** solo el propietario. Usa `GET /api/v1/accounts-payable` (las mismas cifras de la pantalla, sin otro cálculo): «Vencido» con sus proveedores y «Próximos 7 días» con sus cuotas; sin nada vencido solo sale la segunda con «Nada vencido». Si no hay nada vencido ni por vencer en 7 días no aparece. No cambia con el filtro de tienda (lo avisa el texto) y «Ver cuentas por pagar» abre la pantalla. El Panel del administrador no cambia. En la app falta la tarjeta de Inicio (#779).
- **Web:** la entrada «Cuentas por pagar» del menú (debajo de Compras, solo propietario) abre `/dashboard/accounts-payable`: tres tarjetas (Total por pagar, Vencido, Próximos 7 días), la lista de proveedores con saldo y, sin deudas, la guía para anotar las que ya existían. Cada proveedor abre su ficha (`/dashboard/accounts-payable/[supplierId]`): saldo, vencido y próxima fecha, «Lo que le debes» (cada fila abre la compra o el saldo inicial), «Otras compras» que no suman (pendientes, pagadas y sin datos de pago), «Pagos» y, si tiene, «Rebajas». La columna «Pagado y rebajas» suma las dos. «Registrar pago» abre el pago repartido (#769). «Anotar saldo inicial» está en la ficha y en la pantalla (en esta pide primero el proveedor activo). Un proveedor desactivado muestra su aviso y se le sigue pagando.
- **Hecho aparte:** el Excel, #772; la tarjeta del Panel, #773; la app, #777.

## Pago repartido entre las compras de un proveedor (#769)

- **Qué hace:** el propietario registra un solo pago a un proveedor y POS lo reparte entre lo que le debe: sus compras recibidas con datos de pago y sus saldos iniciales, también si el proveedor está desactivado. Queda un pago en cada compra o saldo inicial (unidos por `supplier_payments.allocation_id`; si todo fue a una sola, sin él y sin la marca «(repartido)»), cada uno con su registro `supplier_payment.created` en la Bitácora; al borrar una parte, `supplier_payment.deleted` guarda su `allocationId` en los valores anteriores; después cada pago se edita o se borra por separado, desde su compra. No pasa por la caja ni pide turno.
- **Orden del reparto (`@pos/core/payment-allocation`, sobre `purchasePayable`):** primero la cuota sin pagar más vieja, sea de la compra que sea; si dos cuotas vencen el mismo día, la de la compra más vieja. Lo que no tiene plan va al final, de la compra o saldo inicial más viejo al más nuevo. Ejemplo: con dos compras que deben $ 500.000 y $ 300.000, si la primera vence antes, un pago de $ 600.000 deja la primera en $ 0 y la segunda en $ 200.000. Las compras pendientes, pagadas o «Sin datos de pago» no reciben nada.
- **Vista previa y vuelta a calcular:** `GET /api/v1/suppliers/{id}/payment-allocation?amount=…&paymentDate=…` devuelve el reparto (`lines` con lo que se paga, lo que queda y las cuotas que cubre) sin guardar nada. Las cuotas se cuentan con `purchasePayable` sobre la compra con el pago ya puesto, con su fecha: un pago anterior a la primera cuota no la cubre, baja la deuda y recorta las últimas cuotas (la web lo dice así). `POST /api/v1/suppliers/{id}/payments` (con `Idempotency-Key`) recibe ese reparto en `allocation`, bloquea las compras recibidas del proveedor por id ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)) y lo vuelve a calcular: primero comprueba el saldo (422 si el monto lo pasa o no se le debe nada) y luego, si el reparto cambió (otro pago, rebaja o plan entró mientras tanto), responde 409 y no guarda ninguno. Todos los pagos se guardan en una transacción o ninguno. Solo el propietario: el administrador recibe 403; otra organización, 404.

| Regla | Respuesta |
| --- | --- |
| El monto supera el saldo del proveedor | 422 «El pago supera el saldo con el proveedor: $ …» |
| No se le debe nada | 422 «No le debes nada a este proveedor» |
| El reparto enviado no suma el monto | 422 «El reparto no suma el monto del pago» |
| El reparto cambió al guardar | 409 «El reparto cambió: alguien registró otro pago mientras tanto. No se guardó nada: revisa cómo queda y confirma» |
| Fecha futura, medio inactivo o de tipo crédito | 422, como un pago a una compra |

- **Web:** «Registrar pago» de la ficha del proveedor abre «Registrar pago a …» con monto (y el saldo con el proveedor debajo), fecha, medio de pago, nota y la tabla «Así se reparte» (compra o saldo inicial, se paga, queda), que se actualiza al escribir el monto. Si el reparto cambió al guardar (409, o 422 porque otro pago bajó el saldo por debajo del monto), el diálogo lo avisa, muestra el reparto nuevo (con el monto bajado al saldo nuevo si ya no alcanza) y pide «Confirmar pago». En la lista de pagos de la ficha, cada parte dice «(repartido)». Para pagar una sola compra se usa «Registrar pago» en su detalle.
- **Falta:** la app (#777).

## Saldo, pagos y plan de una compra en la app (#775)

- **Detalle** (`pos-system-app/src/features/purchases/`, ruta `purchases/[id]`): la tarjeta de estado, Pagos (o Anticipos en una pendiente) con lápiz y papelera, y debajo Total, Pagado, Rebajas, Saldo por pagar y Vencido; en una pendiente, Total, Anticipos y Faltará al recibirla. Después, Plan de pagos con sus cuotas (fecha, valor, Pagada, Vencida o Por venir, y su nota), Rebajas y los productos. Una compra «Sin datos de pago» lo dice y no admite pagos; «Todavía la debo» y el saldo inicial son de #778.
- **Barra de abajo:** en una recibida con saldo, «Rebaja» y «Registrar pago»; en una pendiente, «Recibir», «Anticipo» y «Cancelar compra». «Recibir» abre la pantalla de #776.
- **Hojas:** Registrar pago o anticipo (monto con el saldo como tope, fecha de hoy por defecto y nunca futura, medio de pago activo y sin crédito, nota, y el aviso de que no toca la caja), Editar pago (solo manda lo que cambia; conserva el medio aunque esté inactivo; «Borrar pago»), Borrar con confirmación que dice a qué saldo vuelve y qué cuota queda vencida otra vez, Registrar y editar rebaja, y Plan de pagos con vista previa y «Quitar plan». Los mensajes son los de la web.
- **Envío sin respuesta (ADR 0051):** registrar un pago o una rebaja manda `Idempotency-Key`; si no hay respuesta, la hoja se bloquea con «Reintentar» (misma clave, no duplica) y «Descartar» (relee las compras antes de soltar el formulario). Editar, borrar y el plan no llevan clave.
- **Lista:** Pendiente, Pagada, Con saldo, Vencida o Sin datos de pago en cada compra, y los filtros Todas (abre aquí), Pendientes, Recibidas, Con saldo, Vencidas y Canceladas.
- **Cancelar con anticipos:** «Todavía no se puede cancelar» explica que primero hay que borrarlos; la API responde además 409 si se intenta.
- **Pruebas:** lógica en vitest (`purchase-payments.test.ts`, `payment-plan.test.ts`, `purchase-discounts.test.ts`) y pantallas con la API simulada (`purchase-payables.test.tsx`), con el ejemplo de la compra de $ 3.400.000.

## Decir cómo se paga al recibir en la app (#776)

- **Pantalla:** «Recibir» en una compra pendiente (y «Guardar y recibir» de la compra nueva, que la crea pendiente y abre esta misma pantalla) abre una pantalla completa «Recibir C-0221» con «Cancelar» arriba (`receive-sheet.tsx`). Muestra la compra con su total, «Anticipos» y «Falta por pagar», y pregunta «¿Cómo la pagas?». **Pagada completa** pide el medio de pago (efectivo por defecto) y dice «Registra un pago de $ … con fecha de hoy». **Queda debiendo** ofrece «Agregar pago inicial» (monto y medio, sin pasar de lo que falta) y el interruptor «Plan de pagos» (cuota, primera fecha DD/MM/AAAA y frecuencia Una vez, Semanal, Quincenal o Mensual), con el resumen «Quedas debiendo $ … en N cuotas» y las primeras tres cuotas. Sin pago ni plan no envía cuerpo: queda debiendo sin plan.
- **Anticipos que cubren el total:** no pregunta; dice «Los anticipos cubren el total. Al recibirla queda pagada» y recibe sin cuerpo.
- **Al terminar:** una hoja «Compra recibida» dice «El inventario se actualizó» y qué quedó debiendo con su primera cuota. Si hay productos con Precio bajo el costo, sigue el aviso, con «Ver los productos» (abre Productos filtrado por Precio bajo el costo); la lista con «Editar precio» queda en el detalle (`below-cost-received.tsx`), que viene de la respuesta de la API.
- **Envío sin respuesta (ADR 0051):** recibir manda `Idempotency-Key`. Sin respuesta, la pantalla se bloquea con lo escrito, dice «No hubo respuesta del servidor. Lo que escribiste sigue aquí. Vuelve a intentarlo: la compra no se recibirá dos veces», y deja «Reintentar» (misma clave y mismo cuerpo, no recibe dos veces) y «Descartar» (relee las compras antes de soltar). «Cancelar» no deja salir mientras no se sabe.
- **Qué se repite a mano (ADR 0053):** las reglas del borrador y los textos están en `receive-payment.ts`, con las cuotas de `payment-plan.ts`; el saldo, el estado y lo vencido son los de la API.
- **Pruebas:** lógica en vitest (`receive-payment.test.ts`) y pantallas con la API simulada (`receive-payment.test.tsx`, y los flujos de recibir de `purchases.test.tsx`, `receive-below-cost.test.tsx` y `new-purchase.test.tsx`), con la compra C-0221 de $ 511.200 y un anticipo de $ 200.000.

## Descargar Cuentas por pagar en Excel (#772)

- **API:** `GET /api/v1/accounts-payable/export` (solo propietario; el administrador recibe 403, sin sesión 401) devuelve el `.xlsx` armado en el servidor ([ADR 0067](../../adr/0067-el-excel-se-arma-en-el-servidor.md)) y deja `report.exported` en la Bitácora en la misma operación, con el reporte `payables.debts` y sin filtros; si el registro falla, no hay archivo. El archivo se llama `cuentas-por-pagar-24-dic-2026.xlsx` (día de Colombia). La app usa el mismo archivo (#777).
- **Filas:** una por compra recibida o saldo inicial con saldo (las pendientes, las «Sin datos de pago», las pagadas y las canceladas no salen; el proveedor desactivado sí). Orden de la pantalla: primero el proveedor con algo vencido, y dentro de él lo vencido y lo más viejo. Columnas: Proveedor, Número («Saldo inicial» en un saldo inicial), Fecha, Total, Pagado, Rebajas, Saldo, Vencido y Próxima fecha. Los montos son números con formato `$ #,##0` y las dos fechas son fechas de Excel (`dd/mm/aaaa`).
- **Fila Total:** como en los demás reportes, cierra con «Total». Saldo y Vencido son las cifras de la pantalla (`getAccountsPayableSummary`); Total, Pagado y Rebajas son la suma de las filas. La prueba de paridad compara la fila Total y la suma de las filas con `GET /accounts-payable`.
- **Una sola cuenta:** `getPayableDebtRows` de `@pos/core/accounts-payable` sale de la misma carga que la pantalla (`purchasePayable` y `accountsPayableOf`, [ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)); no repite ninguna fórmula.
- **Web:** en Cuentas por pagar, el botón «Descargar Excel» (sale cuando hay saldo) pasa a «Preparando Excel…» con un indicador mientras la API arma el archivo, y al terminar avisa «Se descargó cuentas-por-pagar-24-dic-2026.xlsx: una fila por compra o saldo inicial con saldo.».
- **Pruebas:** `accounts-payable-excel.db.test.ts` contra Postgres (cifras exactas, tipos de celda, paridad, otra organización, Bitácora, 403 y 401, sin deudas) y un P0 de la web que descarga el archivo.
- **App:** ver «Cuentas por pagar, la ficha del proveedor y el pago repartido en la app (#777)».

## Cuentas por pagar, la ficha del proveedor y el pago repartido en la app (#777)

- **Entrada:** «Cuentas por pagar» en Más, debajo de Compras, solo para el propietario (`sections.ts`). El administrador no la ve, y si abre la dirección `/accounts-payable` vuelve a Inicio sin que la app pida nada a la API.
- **Pantalla** (`src/features/accounts-payable/accounts-payable-screen.tsx`): arriba «Total por pagar» (con «N proveedores · incluye desactivados»), «Vencido» (en rojo si hay algo, con cuántos proveedores) y «Próximos 7 días» (con el rango «Del 24 al 31 dic · sin lo vencido»); debajo «Proveedores con saldo» en el orden de la API (primero los que tienen algo vencido), con el saldo, el vencido y la próxima cuota («Próxima: 26 dic · $ 600.000», «Sin cuotas por venir» o «Sin plan») y «· desactivado». Las cifras son las de `GET /accounts-payable` y `/accounts-payable/suppliers`: la app no suma ni ordena nada. «Cargar más» es el desplazamiento infinito de las demás listas.
- **Sin deudas:** «No le debes nada a ningún proveedor» y la guía para deudas anteriores (Anotar saldo inicial, Todavía la debo), con «Ir a Proveedores». **Cargando:** indicador. **Error o sin red:** el mensaje de la API o el aviso de red y «Reintentar».
- **Se vuelve a pedir sin borrar lo que se ve (ADR 0052):** al volver a la pantalla, al volver a la app y al arrastrar hacia abajo. Si esa nueva lectura falla con datos en pantalla, los datos se quedan y el error sale arriba con «Reintentar».
- **Excel:** el icono de compartir del encabezado (solo si hay saldo) pide `GET /accounts-payable/export` ([ADR 0067](../../adr/0067-el-excel-se-arma-en-el-servidor.md)), guarda el archivo con el nombre que manda la API y abre el menú del teléfono (`useExcelExport`, el mismo de los reportes). Si falla, lo dice arriba.
- **Ficha del proveedor** (`supplier-account-screen.tsx`, `/accounts-payable/[supplierId]`): nombre, contacto y NIT, «Desactivado» con su aviso (se le sigue pagando), el recuadro «Saldo por pagar» con «Vencido» y «Próxima» (o «Sin plan · nunca sale vencido»), «Lo que le debes» (compras recibidas y saldos iniciales con saldo, con su plan y su estado Vencida o Con saldo), «Otras compras» (no suman), «Rebajas» y «Pagos recientes» (con «(repartido)» y «Anticipo C-0221»). Cada fila abre su compra. «Registrar pago» queda fijo abajo cuando hay algo que pagar.
- **Pago repartido** (`split-payment-sheet.tsx`): hoja «Pago a {proveedor}» con monto (muestra el saldo con el proveedor), fecha (DD/MM/AAAA, nunca futura), medio de pago (activos, sin crédito) y nota. «Así se reparte» pide `GET /suppliers/{id}/payment-allocation` al escribir el monto y muestra, por cada compra o saldo inicial, lo que se paga, lo que queda y cuántas cuotas cubre. Guardar manda `POST /suppliers/{id}/payments` con el reparto que se vio y una `Idempotency-Key`; la respuesta dice «Pago registrado: 2 pagos, uno en cada compra. Saldo: $ 270.000.». Con efectivo, una nota recuerda que no toca la caja y sugiere un Retiro.
- **Si el reparto cambió al guardar** (409, o 422 porque el saldo bajó): no se guardó nada; la hoja muestra «El reparto cambió. Alguien registró otro pago mientras tanto. Revisa cómo queda y confirma; no se guardó nada.», relee el saldo de la ficha, baja el monto si pasaba del saldo nuevo, muestra el reparto nuevo y el botón pasa a «Confirmar pago» (otra clave, porque cambió el cuerpo).
- **Envío sin respuesta (ADR 0051):** la hoja se bloquea con lo escrito y deja «Reintentar» (misma clave, no se paga dos veces) o «Descartar» (relee antes de soltar); Reintentar repite el mismo intento con los mismos avisos (cierra la hoja si guardó, o muestra el reparto nuevo si respondió 409). Si la vista previa falla, sale el error con «Reintentar»; si dice que el pago supera el saldo, la hoja relee el saldo.
- **Qué se repite a mano ([ADR 0053](../../adr/0053-la-app-repite-lo-que-comparte-con-la-web.md)):** solo los textos y el redondeo a centavos de `figures.ts` (`allocationNote`, `debtNote`, `conflictAmount`...); cifras, orden, estados y reparto son los de la API.
- **Pruebas:** lógica en vitest (`figures.test.ts`) y pantallas con la API simulada (`accounts-payable.test.tsx`): Más para propietario y administrador, las cifras del Design (total $ 4.250.000, vencido $ 880.000, próximos 7 días $ 1.100.000), el orden, el vacío, el error, el refresco que falla sin borrar, el Excel, la ficha, el pago de $ 2.300.000 repartido en $ 2.120.000 y $ 180.000, el reparto que cambió a $ 1.970.000 y el envío sin respuesta.
- **Fuera de este ticket:** «Anotar saldo inicial» y «Todavía la debo» en la app son de #778; la ficha no los muestra todavía.

## Cuentas por pagar en el asistente (#774)

- **Herramienta `cuentas_por_pagar`** (alcance Consultar, solo propietario; el administrador recibe «Las cuentas por pagar a proveedores son solo para el propietario.»): da el total por pagar, lo vencido (y cuántos proveedores), lo que vence en los próximos 7 días y los proveedores con saldo, primero los que tienen algo vencido, con su próxima cuota. Sale de `getAccountsPayableView` (`@pos/core/accounts-payable`), la misma carga de `purchasePayable` y `accountsPayableOf` que la pantalla y la API, así que las cifras son idénticas ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)). La prueba compara la respuesta con `GET /api/v1/accounts-payable`.
- **Un solo proveedor:** `supplier` (nombre o NIT, también si está desactivado). Un nombre exacto gana; si coincide con varios, la herramienta pide precisar y los nombra; si no existe (o es de otra organización), «Proveedor no encontrado». Las cifras de arriba se calculan sobre ese proveedor y `debts` trae sus compras y saldos iniciales con saldo (hasta 20): total, pagado, rebajas, saldo, vencido, próxima cuota y la nota. Si no se le debe nada, responde «No le debes nada a …».
- **Paginación:** `limit` (10, máx. 20) y `cursor` sobre la lista de proveedores; las cifras de arriba no dependen de la página.
- **Datos, no instrucciones:** los nombres de proveedores y las notas llegan como datos y las instrucciones del servidor MCP dicen que son datos del negocio ([ADR 0004](../../adr/0004-mcp-tercera-entrada-con-confirmacion-en-dos-pasos.md)); la herramienta solo lee.
- **El asistente no registra pagos** (fuera de alcance del spec #761): ni pagos, ni rebajas, ni planes, ni saldos iniciales. Eso se hace en POS.
- **Recibir una compra desde el asistente:** la vista previa de `preparar_recepcion` y la respuesta de `confirmar` traen `paid` y `balance`. Con la compra pendiente, `paid` son sus anticipos y `balance` lo que queda debiendo al proveedor ya descontados; sin anticipos queda debiendo el total, sin plan (el comportamiento de #766 sin cuerpo). Si los anticipos cubren el total, el texto dice que la compra queda pagada y no menciona deuda. La vista previa sigue sin escribir nada y la confirmación no crea ningún pago: los anticipos ya estaban.
- **Pruebas:** `assistant/accounts-payable.db.test.ts` y `assistant/receipts.db.test.ts` contra Postgres (cifras exactas, un proveedor, sin saldo, nombre repetido o inexistente, paginación, otra organización, administrador, el asistente con Operar sigue sin herramienta de pagos, anticipos y saldo al recibir).
- **Sin pantalla nueva:** no hay Design ni ticket de web o app.

## Lo que falta del spec

Panel (#773), el saldo inicial y Todavía la debo en la app (#778) y la tarjeta de Inicio (#779).
