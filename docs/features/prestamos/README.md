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
- **Falta en la app:** el plan de cuotas y «Pagar cuota» (#841), abono y rebaja (#842) y las tarjetas de Más e Inicio (#843). Los pagos, «Pagar todo» y las fotos son de #840 (abajo).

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

## Plan de cuotas (#830)

- **Web, al registrar:** la tarjeta «Plan de cuotas» elige entre «Cuotas iguales» y «Sin plan» (por defecto). Con cuotas: frecuencia (diaria, semanal, quincenal o mensual; la diaria cuenta todos los días, con domingos y festivos), número de cuotas (1 a 400), tasa mensual opcional, valor de la cuota y primera fecha (por defecto, un periodo después del préstamo, y la sigue si cambia la fecha del préstamo). Con tasa, la cuota se calcula como capital × tasa × días / 30 + capital / cuotas, redondeada al peso ($ 1.000.000 al 10 % diario por 60 días da 60 cuotas de $ 20.000); se puede cambiar y lo que vale es la cuota guardada. La tasa acepta coma o punto («2,5» y «2.5» son 2,5 %) y no pasa de 100. Si la cuota se escribió a mano, cambiar la tasa no la pisa: la ayuda dice «Con la tasa sería $ X» y «Usarla» la aplica. Antes de guardar, «Devuelves $ X» muestra el total, los intereses, las fechas y cuánto de cada cuota es capital e intereses; en rojo si devuelves menos que el capital. «Solo intereses» es de #831.
- **Web, en el detalle:** el subtítulo dice la tasa y la cuota; la tarjeta «Cuotas» muestra la última pagada y las cinco siguientes (fecha, valor, capital + intereses y estado: Pagada, Vencida con hace cuántos días, Hoy o Por venir) y «Ver las N cuotas». «Corregir plan» (o «Definir plan» si no tiene) abre el mismo formulario con «Quitar plan»; los pagos se conservan. El Resumen suma «Falta con intereses» y, en rojo, «Vencido»; el estado dice «Vencido $ X», «Al día», «Sin plan» o «Pagado». La lista suma la columna «Próxima cuota». Sin plan nada sale vencido.
- **El total:** es número de cuotas × valor, salvo que difiera del capital más los intereses de la tasa (sin tasa, del capital) en menos de un peso por cuota: entonces es ese y la última cuota absorbe el redondeo. Así $ 1.000.000 en 3 cuotas de $ 333.333 sin tasa devuelven $ 1.000.000 (la última, $ 333.334), y $ 1.000.000 en 12 mensuales al 2 % (cuota de $ 103.333) devuelven $ 1.240.000 (la última, $ 103.337). La API calcula igual el total cuando no se envía.
- **Pagar cuota:** con plan, el botón principal es «Pagar cuota»: propone lo que falta de la cuota más vieja sin pagar (en la última cuota, todo el capital pendiente más los intereses de esa cuota), el medio del último pago (o el de la entrada), y reparte capital e intereses según el plan. «Cubre» muestra qué cuotas cubre ese monto (tres y el resumen del resto si son más de cuatro), si queda media cuota pendiente o si quedas al día. El monto puede pasar de lo que falta del plan si el excedente va en «Intereses y otros cobros» (la mora); la parte de capital nunca pasa del capital que debes. El pago que cubre la última cuota propone todo el capital que queda, y la mora de más va a intereses; si las cuotas se acaban y aún queda capital, el préstamo sigue abierto.
- **Núcleo:** `@pos/core/loan-plan` (puro, también lo usa la web): `suggestedInstallment`, `planFigures`, `loanPlanProblem`, `loanInstallments`, `loanPlanStanding` y `proposeLoanPayment`. Reusa `installmentDueDate` y `coverInstallments` del plan de pagos a proveedor, que suma la frecuencia diaria sin cambiar las otras. `@pos/core/loan-plans` (`setLoanPlan`, `removeLoanPlan`).
- **Cómo cubre:** los pagos suman su monto completo (capital e intereses) y cubren las cuotas por orden, primero la más vieja; un plan definido después de pagar cuenta esos pagos. Los intereses de cada cuota son los intereses del plan entre las cuotas, redondeados al peso, y la última lleva el resto (12 cuotas de $ 1.000.000 sobre $ 10.000.000 dan $ 166.667 de intereses cada una). Una cuota está vencida si su día terminó en Colombia y no se cubrió completa. «Falta con intereses» es lo que les falta a las cuotas, pero nunca menos que el capital pendiente más los intereses que les quedan: si se pagaron más intereses que los del plan, o las cuotas se acabaron y queda capital, lo dice el capital. Como los pagos cubren por su monto completo, la mora que va en intereses también cubre: con cuota de $ 20.000, un pago de $ 25.000 con $ 5.000 de mora deja $ 15.000 pendientes en la cuota siguiente. Se mantiene así porque POS no guarda la mora aparte de los intereses, y el banco reparte capital e intereses distinto del plan: cubrir solo con el capital marcaría vencidas cuotas ya pagadas.
- **API:** `POST /api/v1/loans/{id}/plan` (`{ frequency, installments, installmentAmount, firstDate, monthlyRate?, total? }`, define o corrige) y `DELETE /api/v1/loans/{id}/plan`, sin `Idempotency-Key`; responden el préstamo. `POST /loans` acepta `plan`. `GET /loans` y `/loans/{id}` traen `plan` (con total, intereses, lo que falta, lo vencido y la próxima cuota) y el detalle, `installments`. Sin `total`, es valor × cuotas.
- **Base:** columnas `plan_*` en `loans` (frecuencia, cuotas, valor, total, primera fecha y tasa), con un `CHECK` que pide todas o ninguna, de 1 a 400 cuotas, total no menor que el capital y una última cuota de más de cero y menor que el valor de las demás más un peso por cuota. Migración `20261226160000_loan_plans`. Sin tablas nuevas.

| Regla del plan | Mensaje |
| --- | --- |
| De 1 a 400 cuotas | «El número de cuotas va de 1 a 400» |
| Total no menor que el capital | «Con estas cuotas devuelves menos que el capital» |
| Última cuota de más de cero y menor que el valor de la cuota más un peso por cuota | «El total no cuadra con las cuotas: la última quedaría en cero o mayor que las demás» |
| Total no mayor que $ 9.999.999.999,99 | «El total del plan es demasiado grande» |
| Primera cuota no antes del préstamo | «La primera cuota no puede ser antes del préstamo» |
| Tasa de más de 0 y hasta 100 %, dos decimales como mucho | «La tasa mensual debe ser mayor a 0 y no pasar de 100 %, con dos decimales como mucho» |
| Corregir el capital por encima del total del plan | «Con estas cuotas devuelves menos que el capital» (422) |

- **Bitácora:** `loan_plan.created` («Plan de cuotas definido»), `loan_plan.updated` («Plan de cuotas corregido», con el plan anterior y el nuevo) y `loan_plan.removed` («Plan de cuotas quitado»), en el tema Negocio. Guardar el mismo plan no escribe ni registra.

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
- **App:** ver abajo, «Pagos y fotos en la app (#840)».

## Pagos y fotos en la app (#840)

- **Detalle** (`src/features/loans/loan-detail-screen.tsx`): debajo de «Cuotas», la tarjeta «Pagos» (`loan-payments-card.tsx`) lista cada pago, del más reciente al más viejo, con su fecha, medio, capital, intereses y monto, la marca de fotos y el lápiz para corregir. El resumen suma «Intereses pagados» y la fila «Pagaré» abre «Pagaré o contrato». Abajo, la barra fija con «Pagar todo» y «Registrar pago», deshabilitados con el préstamo pagado.
- **Registrar y corregir** (`loan-payment-sheet.tsx`, hoja a pantalla casi completa): monto, capital e «Intereses y otros cobros» (escribir uno calcula el otro, las mismas reglas de la web repetidas a mano en `loan-payments.ts`, ADR 0053), fecha como DD/MM/AAAA (pasada o de hoy), medio de pago sin los de tipo crédito, nota y «Foto del recibo». El botón dice «Pagar $ X». «Pagar todo» muestra el capital que debes, pide los intereses de cierre (aunque sean $ 0), suma «Pagas en total» y manda `payOff: true`; si el capital cambió en otra sesión, la API responde 409 y no guarda nada.
- **Si no se sabe si se guardó** (ADR 0051): registrar y «Pagar todo» van por `useIdempotentMutation()`; con `InDoubt` la hoja conserva el intento, ofrece «Reintentar» con la misma llave y «Descartar» solo después de releer el préstamo. Corregir y borrar no llevan llave.
- **Borrar:** «Borrar pago» (desde «Corregir pago») pide confirmación, dice a cuánto vuelve el capital y avisa que queda en la Bitácora.
- **Fotos:** hasta 3 en cada pago y en el préstamo, con cámara (con la vista previa «Revisa la foto») o galería, al registrar o después. Se guarda primero el pago y la foto sube y se asocia después; si falla, el pago queda guardado y «Reintentar la foto» manda solo la foto (la que ya subió no se sube otra vez). «Soporte del pago» y «Pagaré o contrato» muestran, agregan, amplían y quitan (con confirmación) las fotos. Todo se ve solo si `/me` dice `features.paymentReceipts`. Reusa los componentes de las fotos de Cuentas por pagar (#826): `ReceiptField`, `ReceiptsSheet`, `ReceiptViewer` y `useReceiptUploads`.
- **Sin cambio de contrato ni de servidor:** la app usa lo de #829 y #834.

## Plan de solo intereses (#831)

- **Qué guarda:** el valor de los intereses de cada cuota (`installmentAmount`), la frecuencia, la primera fecha y la fecha final (`finalDate`), que cobra también todo el capital; la tasa mensual es solo un dato que puede proponer el valor (`suggestedInterest`: capital × tasa × días / 30, al peso). No guarda el total: es el capital más los intereses de todas las cuotas, así que sigue al capital si se edita.
- **Las cuotas:** siguen la frecuencia desde la primera fecha mientras sean anteriores a la fecha final; la última va en la fecha final, aunque no caiga en el ciclo, y vale los intereses más el capital. El número de cuotas sale de las fechas (máximo 400). Ejemplo C: $ 10.000.000, $ 300.000 el 5 de cada mes de ene a jun, son 6 cuotas, devuelve $ 11.800.000 y la última es de $ 10.300.000.
- **Cómo cubre:** las cuotas de intereses se cubren solo con la parte de intereses de los pagos, en orden; el capital pagado antes de la última cuota solo baja la última. Así un abono a capital, o un plan de cuotas iguales cambiado a solo intereses con pagos hechos, no da por pagados los intereses. `loanInstallments`, `proposeLoanPayment` y `nextInstallmentAmount` reciben `interestPaid`; cada cuota trae `pendingInterest`.
- **Pagar cuota:** propone todo como intereses hasta la última, que suma el capital pendiente más sus intereses; un pago menor que los intereses de la última cuota también es todo intereses. «Falta con intereses» es el capital pendiente más los intereses que quedan.
- **Web:** la tarjeta «Plan de cuotas» ofrece tres opciones (Cuotas iguales, Solo intereses y Sin plan); el diálogo de corregir ofrece las dos primeras (cambiar de tipo limpia el valor para que la tasa lo proponga). En el detalle, la descripción dice «Intereses el 5 de cada mes. El capital completo se paga el …»; con más de seis cuotas se ven tres, «… N cuotas más» y la última.
- **API:** `POST /loans/{id}/plan` y `POST /loans` aceptan `kind: INTEREST_ONLY` con `finalDate` (obligatoria; sin `installments` ni `total`). 422 con intereses en cero, fecha final antes de la primera o inválida, más de 400 cuotas o primera cuota antes del préstamo. Bitácora con `kind` y `finalDate`.
- **Base:** `plan_kind` y `plan_final_date`; `loans_plan_check` valida cada tipo (en solo intereses `plan_total` es nulo).

## Abono a capital y rebaja del prestamista (#832)

- **Qué son:** el **abono a capital** es un pago extra que va todo a capital y no cubre cuotas; lleva medio de pago, cuenta como pago (Capital pagado, Entradas y salidas de dinero) y no tiene intereses. La **rebaja del prestamista** es capital que el prestamista perdona: lleva motivo, baja el capital y no es un pago ni una ganancia (no sale en ningún reporte). Ninguno supera el capital pendiente ni acepta fechas futuras.
- **El plan nuevo, en la misma transacción:** si el préstamo tiene plan, el abono o la rebaja traen el plan que queda (`plan`), que reemplaza las cuotas sin cubrir y se valida contra el capital que queda. Sin plan, no se pide. Si el capital llega a cero, no lleva plan (422 si se envía) y el préstamo queda pagado.
- **Versiones del plan:** el préstamo guarda `plan_version`; cada abono o rebaja sube la versión y guarda en `replaced_plan` el plan que reemplazó y en `plan_version` la versión anterior. Los pagos de cuotas guardan la versión en que se hicieron: solo los de la versión actual cubren cuotas, así que los pagos anteriores se quedan con el plan anterior. El plan nuevo se arma sobre su **capital del plan** (`planCapital`: lo prestado menos lo que bajaron los pagos, abonos y rebajas de versiones anteriores), y `plan` trae `capital` e `interestPaid` de esa versión.
- **Borrar:** borrar un abono o una rebaja devuelve el plan anterior si es el último cambio, el plan nuevo no tiene pagos y el plan anterior alcanza para el capital que vuelve a deberse (`loan_plan.restored`). Si no, y el préstamo tiene plan o lo tenía antes del abono o la rebaja, `deleteNeedsPlan` es verdadero y el borrado pide el plan que queda en el cuerpo del `DELETE` (`{ plan }`), validado contra el capital que vuelve a deberse (`loan_plan.updated`, o `loan_plan.created` si ya no tenía plan); sin él, 422 «El plan anterior ya no sirve: escribe el plan que queda». Así, un plan anterior que ya no cubre el capital (porque se borró otro ajuste o se subió lo prestado) nunca vuelve solo. Si el abono o la rebaja se hicieron sin plan y después se definió uno sin pagos, borrarlos lo quita: `deleteRemovesPlan` lo dice y la web lo avisa antes de borrar. Un préstamo con rebajas no se borra (409).
- **Corregir:** de un abono se corrigen la fecha, el medio y la nota, nunca el monto (422: «El monto de un abono no se corrige: bórralo y anótalo otra vez»). Una rebaja no se corrige: se borra y se anota otra vez.
- **Web:** «Más acciones» del detalle suma «Abonar a capital» y «Registrar rebaja». El diálogo pide monto, fecha (hoy por defecto) y medio de pago o motivo, y, si hay plan, «Plan después del abono» con el mismo formulario del plan: propone el mismo valor de cuota con las cuotas que alcancen para el capital que queda (en solo intereses, los intereses en proporción) y la primera fecha en la cuota más vieja sin pagar; abajo, «Devuelves $ X». Los abonos salen en «Pagos» con «Abono a capital»; las rebajas, en la tarjeta «Rebajas» con su motivo y la papelera. El Resumen suma «Rebajas» y el encabezado usa el capital sobre el que se armó el plan. El abono acepta la foto del recibo, como un pago.
- **API:** `POST /api/v1/loans/{id}/prepayments` (`{ amount, paymentDate?, paymentMethodId, notes?, plan? }`, 201 con `{ payment, loan }`) y `POST /api/v1/loans/{id}/discounts` (`{ amount, discountDate?, reason, plan? }`, 201 con `{ discount, loan }`), las dos con `Idempotency-Key`. `DELETE /loans/{id}/discounts/{discountId}` y `DELETE /loans/{id}/payments/{paymentId}` aceptan `{ plan }` opcional. `GET /loans/{id}` trae `discounts` y cada pago su `kind` (`PAYMENT` o `PREPAYMENT`) y `deleteNeedsPlan`.
- **Base:** migración `20261226180000_loan_prepayments_discounts`: enum `loan_payment_kind`, `loans.plan_version`, `loan_payments.kind`, `plan_version` y `replaced_plan` (un abono no tiene intereses, `CHECK`), y la tabla `loan_discounts` con RLS y la llave compuesta al préstamo (37 en `rls-ci.sql`). El `CHECK` del plan pide total no menor que el capital solo en la versión 0: después se valida contra el capital del plan.
- **Bloqueo:** el abono lee antes el medio de pago y después bloquea el préstamo; la rebaja y los borrados bloquean el préstamo antes de leer sus pagos ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)).
- **Bitácora:** `loan_prepayment.created`, `.updated` y `.deleted` («Abono a capital registrado», «modificado» y «borrado»), `loan_discount.created` y `.deleted` («Rebaja del prestamista registrada» y «borrada»), `loan_plan.replaced` («Plan de cuotas reemplazado», con el anterior y el nuevo) y `loan_plan.restored` («Plan de cuotas anterior devuelto»), en el tema Negocio.

| Regla del abono y la rebaja | Mensaje |
| --- | --- |
| No más que el capital pendiente | «El abono supera el capital que debes: $ X» · «La rebaja supera el capital que debes: $ X» |
| Fecha no futura en hora de Colombia | «La fecha del abono no puede ser futura» · «La fecha de la rebaja no puede ser futura» |
| Con plan, trae el plan que queda | «Escribe el plan que te queda después del abono» · «… después de la rebaja» |
| Sin plan si el capital llega a cero | «El capital queda en cero: el abono no lleva plan» · «… la rebaja no lleva plan» |
| La rebaja lleva motivo | «Escribe el motivo de la rebaja» |
| Borrar un préstamo con rebajas | «El préstamo tiene rebajas: no se puede borrar» (409) |

- **Falta en la app (#842):** registrar y borrar abonos y rebajas (el `DELETE` de un pago en la app no manda cuerpo, así que aún no puede borrar un abono que pida plan); mientras tanto, la app propone «Pagar cuota» con lo prestado y no con el capital del plan.

## Lo que falta del spec #820

Reportes (#833), vencido y próximos con la tarjeta del Panel (#835), aviso por correo (#836), Excel (#837), asistente (#838) y la app (#840 a #843; #839 ya está).
