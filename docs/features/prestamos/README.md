# Préstamos

La plata que un banco, un familiar o un prestamista le presta al negocio y que hay que devolver (GLOSSARY.md: «Préstamo»). Lo maneja solo el propietario y no pasa por la caja, el turno ni el arqueo ([ADR 0073](../../adr/0073-un-prestamo-separa-capital-e-intereses.md)). Spec #820.

## Qué hay (#828)

- **Web:** «Préstamos» en el menú del propietario, después de Cuentas por pagar; el administrador no lo ve.
  - **Lista** (`/dashboard/loans`): el recuadro «Capital que debes» con cuántos préstamos están abiertos, la tabla «Lo que debes» (prestamista con su nota, prestado, capital que debes, próxima cuota y estado) y aparte «Pagados». Sin préstamos, explica para qué sirve y ofrece «Registrar préstamo». En el celular las filas son tarjetas.
  - **Registrar** (`/dashboard/loans/new`): página propia con dos bloques. «Préstamo»: ¿quién te prestó? (sugiere los prestamistas ya usados, con cuántos préstamos tiene cada uno, o «Usar … como nombre nuevo»), capital, fecha del préstamo (hoy por defecto, nunca futura) y nota. «Entrada de dinero»: «¿Entró la plata al negocio?». Si entró, fecha de la entrada, medio de pago (sin los de tipo crédito) y, con «Me entregaron menos de lo prestado», la plata que entregaron, con el aviso de lo descontado. Si no entró, solo el capital que se debe hoy. Debajo, el préstamo queda sin plan: «Debes $ X. Sin intereses y sin fechas».
  - **Detalle** (`/dashboard/loans/{id}`): resumen (prestado, capital pagado, capital que debes) y los datos del préstamo (estado, fecha, si entró al negocio y por qué medio, lo entregado y lo descontado, nota). «Más acciones» trae Editar y Borrar.
  - **Editar** (`/dashboard/loans/{id}/edit`) usa el formulario de registrar y manda solo lo que cambió. **Borrar** pide confirmación y avisa que queda en la Bitácora.
- **Núcleo:** `@pos/core/loan-figures` (`loanFigures`, `loansSummary`) es el único lugar donde se calcula el capital pendiente ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)); `@pos/core/loans` (`recordLoan`, `updateLoan`, `deleteLoan`, `listLoans`, `getLoan`, `suggestLenders`).
- **API:** `GET /api/v1/loans` (`summary` con el capital que se debe y cuántos abiertos y pagados, y `data` con los abiertos primero), `GET /api/v1/loans/lenders?q=` (como mucho 10, sin importar tildes ni mayúsculas), `GET /api/v1/loans/{id}`, `POST /api/v1/loans` con `Idempotency-Key`, y `PATCH` y `DELETE /api/v1/loans/{id}` sin ella. Solo el propietario: el administrador recibe 403; un préstamo de otra organización es 404.
- **Base:** tabla `loans` con RLS y la llave compuesta del medio de pago (34 en `rls-ci.sql`). Guarda prestamista, capital, fecha, nota y, si hubo entrada, `disbursed_on`, `payment_method_id` y `disbursed_amount`: los tres juntos o ninguno, y lo entregado entre cero y el capital (`CHECK`). El capital pendiente no se guarda.

## La app (#839)

- **Dónde:** Más › Tu negocio › «Préstamos», solo para el propietario (`src/features/loans/`, rutas `src/app/loans/`). Un administrador no ve la entrada y, si llega por la dirección, `OwnerOnly` lo saca sin pedir nada.
- **Lista:** `GET /loans`: el recuadro «Capital que debes» con las cifras de la API (nunca se suman en la app), «Lo que debes», «Pagados» y, sin préstamos, la explicación con «Registrar préstamo».
- **Registrar y editar:** una pantalla (`loan-form.tsx`) con las mismas reglas de la web, repetidas a mano en `loan-draft.ts` (ADR 0053). Fechas escritas como DD/MM/AAAA, como en Gastos. Registrar va por `useIdempotentMutation()` con `InDoubt`; editar manda solo lo que cambió y, si no cambió nada, vuelve sin escribir.
- **Detalle:** `GET /loans/{id}` (abre también por su dirección), con Editar y «Borrar préstamo»; si `canDelete` es falso explica por qué no se borra.
- **Falta en la app:** el plan de cuotas, «Pagar cuota», abono, rebaja y «Pagar todo» (#840 a #842), las fotos del pagaré (soportes) y las tarjetas de Más e Inicio (#843).

## Pagos (#829)

- **Web:** en el detalle, «Registrar pago» abre un diálogo con monto, fecha (hoy por defecto; puede ser pasada, nunca futura), medio de pago (sin los de tipo crédito), capital e «Intereses y otros cobros» (escribir uno calcula el otro: el capital es el monto menos los intereses, y nunca más que el monto) y nota. El botón dice «Pagar $ X» y el aviso trae el capital que quedó o «El préstamo quedó pagado». «Más acciones» suma «Pagar todo»: muestra el capital que debes, pide los intereses y otros cobros (con $ 0 si no cobra), fecha y medio, y suma «Pagas en total». La tarjeta «Pagos» lista cada pago (fecha, medio, capital, intereses y otros, monto) del más reciente al más viejo, con lápiz para corregir y papelera para borrar (con confirmación); en el celular son tarjetas. El Resumen suma «Intereses pagados». Con el préstamo pagado, «Registrar pago» y «Pagar todo» quedan deshabilitados; un pago se puede corregir o borrar igual. «Borrar préstamo» dice «Borrar (tiene pagos)» y queda deshabilitado.
- **Núcleo:** `@pos/core/loan-payments` (`recordLoanPayment`, `updateLoanPayment`, `deleteLoanPayment`); `loanFigures` recibe los pagos (`{ amount, interest }`) y da `capitalPaid` e `interestPaid`.
- **API:** `POST /api/v1/loans/{id}/payments` con `Idempotency-Key` (`{ amount, interest?, paymentDate?, paymentMethodId, notes? }`, 201 con `{ payment, loan }`), y `PATCH` y `DELETE /api/v1/loans/{id}/payments/{paymentId}` sin ella (`{ payment, loan }` y `{ loan }`). `GET /loans/{id}` trae `payments` (`LoanDetail`). «Pagar todo» es un pago cuyo monto es el capital pendiente más los intereses, con `payOff: true`: si el capital pendiente cambió en otra sesión y el pago ya no lo deja en cero, responde 409 («El capital que debes cambió: ahora es $ X») sin guardar nada.
- **Base:** tabla `loan_payments` (fecha, monto, `interest`, medio, nota) con RLS y dos llaves compuestas, al préstamo y al medio de pago (36 en `rls-ci.sql`). `CHECK`: monto mayor que cero e intereses entre cero y el monto. La parte de capital no se guarda.

| Regla del pago | Mensaje |
| --- | --- |
| Intereses no mayores que el monto (pueden ser todo) | «Los intereses no pueden superar el monto del pago» |
| Intereses de cero o más, con dos decimales como mucho (también en el núcleo) | «Los intereses no pueden ser negativos» · «Los intereses admiten como mucho dos decimales» |
| Parte de capital no mayor que el capital pendiente | «La parte de capital supera el capital que debes: $ X» |
| Fecha no futura en hora de Colombia | «La fecha del pago no puede ser futura» |
| Medio activo de la organización y no de tipo crédito | «El medio de pago no existe o está inactivo» · «Un pago de préstamo no se hace a crédito» |
| Borrar un préstamo con pagos | «El préstamo tiene pagos: no se puede borrar» (409) |

- **Corregir** aplica las reglas solo a lo que cambia, como en los gastos: el pago conserva su medio aunque esté inactivo y su fecha si no se envía otra; la parte de capital nueva cabe en el capital pendiente más la que ya tenía ese pago. Si lo enviado deja todo igual, no se escribe ni se registra.
- **Pagado y pendiente** salen del capital pendiente: llega a cero y el préstamo queda `PAID`; si se corrige o borra ese pago, vuelve a `OPEN`.
- **Bloqueo:** el pago lee antes el medio de pago y después bloquea el préstamo (`FOR UPDATE`) antes de leer sus pagos: dos pagos a la vez nunca pasan del capital. Borrar el préstamo lo bloquea antes de contar sus pagos ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)).
- **Bitácora:** `loan_payment.created` («Pago de préstamo registrado», con capital e intereses), `loan_payment.updated` (solo lo que cambió, con el prestamista delante) y `loan_payment.deleted`; en el detalle, la fila «Préstamo» muestra el prestamista, en la misma transacción, en el tema Negocio.

## Reglas

| Regla | Mensaje |
| --- | --- |
| Prestamista escrito | «Escribe quién te prestó» |
| Capital mayor que cero, dos decimales como mucho | «El monto debe ser mayor a 0» · «El monto admite como mucho dos decimales» |
| Fecha del préstamo no futura en hora de Colombia | «La fecha del préstamo no puede ser futura» |
| Fecha de la entrada no futura ni anterior al préstamo | «La fecha de la entrada no puede ser futura» · «La plata no pudo entrar antes de la fecha del préstamo» |
| Plata entregada no mayor que el capital; sin ella, todo el capital | «La plata entregada no puede superar el capital» |
| Medio de pago activo de la organización y no de tipo crédito | «El medio de pago no existe o está inactivo» · «La entrada de un préstamo no puede ser a crédito» |
| Capital no menor que lo ya pagado y rebajado | «El capital no puede quedar por debajo de lo ya pagado y rebajado» |

- **Lo descontado** es el capital menos lo entregado: con $10.000.000 prestados y $9.800.000 entregados se deben $10.000.000 y los $200.000 son otros cobros (`disbursement.deducted`). Cómo cuentan en los reportes lo decide #833.
- **Editar** aplica las mismas reglas solo a lo que cambia: una entrada conserva su medio de pago aunque ya esté inactivo mientras no se cambie. `disbursement: null` quita la entrada. Si lo enviado deja todo igual, no se escribe ni se registra.
- **Borrar** es lógico (`is_deleted`) y solo sin pagos ni rebajas (`canDelete`; un pago que fue todo de intereses también cuenta); con pagos es 409 y repetirlo es 404.
- **Bloqueo:** editar y borrar bloquean el préstamo (`FOR UPDATE`) antes de leerlo ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)).
- **Bitácora:** `loan.created` («Préstamo registrado»), `loan.updated` (solo lo que cambió) y `loan.deleted`, en la misma transacción, en el tema Negocio.

## Soportes (#834)

- **Qué es:** hasta 3 fotos del pagaré o contrato en el préstamo y hasta 3 del recibo firmado en cada pago, opcionales y privadas, con las mismas reglas de los soportes de pago a proveedor ([ADR 0072](../../adr/0072-los-soportes-de-pago-son-privados.md)). Usan la misma tabla de enlaces (`LOAN` y `LOAN_PAYMENT`) y la misma subida `POST /payment-receipts`; no hay otra tabla.
- **API:** `POST /loans/{id}/receipts` y `DELETE /loans/{id}/receipts/{receiptId}` (el préstamo) y `POST /loans/{id}/payments/{paymentId}/receipts` y `DELETE …/{receiptId}` (un pago), todas responden `{ receipts }`, sin `Idempotency-Key` y solo para el propietario. Enlazar dos veces la misma foto responde 200 sin duplicarla; la cuarta, 409 «Un préstamo lleva como máximo 3 soportes» o «Un pago lleva como máximo 3 soportes». Clave que no existe, de otra organización o ya enlazada a otro soporte (un pago a proveedor, un préstamo u otro pago): 422 «Esa foto ya está en otro soporte. Súbela de nuevo»; solo el pago repartido de proveedores comparte una foto entre sus partes. `GET /loans/{id}` trae `receipts` y cada pago trae los suyos.
- **El préstamo y el pago primero:** la foto se sube y se asocia después de guardar. Si falla, el préstamo o el pago quedan guardados y se reintenta solo la foto.
- **Bloqueo:** asociar o quitar una foto bloquea el préstamo (`FOR UPDATE`) antes de contar sus soportes ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)).
- **Bitácora:** `loan.receipt_added` y `loan.receipt_removed` («Soporte de préstamo agregado» y «quitado»), `loan_payment.receipt_added` y `loan_payment.receipt_removed` («Soporte de pago de préstamo agregado» y «quitado»), con el prestamista, el monto y cuántas fotos quedan; nunca la imagen ni su dirección.
- **Borrar:** borrar un pago o un préstamo sin pagos conserva sus fotos, que dejan de verse. La limpieza de imágenes huérfanas no las borra.
- **Web:** «Registrar préstamo» lleva la tarjeta «Pagaré o contrato»; «Registrar pago» y «Pagar todo» llevan «Foto del recibo». El detalle muestra la tarjeta «Pagaré o contrato» (ver, agregar y quitar desde el visor) y la columna «Soporte» de los pagos abre «Soporte del pago».
- **Falta:** la app (#840).

## Lo que falta del spec #820

Plan de cuotas iguales y «Pagar cuota» (#830), solo intereses (#831), abono a capital y rebajas (#832), reportes (#833), vencido y próximos con la tarjeta del Panel (#835), aviso por correo (#836), Excel (#837), asistente (#838) y la app (#840 a #843; #839 ya está).
