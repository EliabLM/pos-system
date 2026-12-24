# Cuentas por pagar

Lo que el negocio les debe a sus proveedores por mercancía (GLOSSARY.md: «Cuentas por pagar», «Saldo por pagar», «Pago a proveedor», «Anticipo»). Lo maneja solo el propietario y no pasa por la caja ni por un turno ([ADR 0070](../../adr/0070-el-saldo-por-pagar-es-de-cada-compra-y-no-pasa-por-la-caja.md)). Spec #761.

## Qué hay (#763)

- **Base:** tabla `supplier_payments` (fecha, monto, medio de pago, nota, proveedor y compra), con RLS, llaves compuestas por organización, borrado lógico y `CHECK` de monto mayor que 0. `purchase_id` admite nulo y un `CHECK (num_nonnulls(purchase_id) = 1)` exige la compra: cuando llegue el saldo inicial (#767) pasa a ser «la compra o el saldo inicial». `purchases.payments_tracked` dice si la compra lleva datos de pago.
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

## Lo que falta del spec

Plan de pagos y cuotas vencidas (#765), decir cómo se paga al recibir (#766), saldo inicial y marcar una compra anterior como debida (#767), pantalla de Cuentas por pagar y ficha del proveedor (#768), pago repartido (#769), rebajas (#770), Excel (#772), Panel (#773) y la app (#775 y siguientes).
