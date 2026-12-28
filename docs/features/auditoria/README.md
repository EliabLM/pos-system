# Bitácora (antes Auditoría de eventos sensibles)

Desde #27, las acciones sensibles dejan una fila en `audit_logs` con quién la hizo, en qué organización y los datos clave. El propietario las consulta en **Bitácora** (`/dashboard/audit`) o por la API, solo las de su organización. El administrador no tiene acceso.

Desde #599 (spec #596) esta tabla es la base de la **Bitácora** ([ADR 0065](../../adr/0065-toda-escritura-deja-su-registro-en-la-bitacora.md)): toda escritura del núcleo deja su registro en la misma transacción, o no se hace. #599 cubre el dinero (ventas, abonos, turnos y caja); #600 el catálogo, el inventario, las compras, los gastos, los usuarios y el negocio; #601 las exportaciones a Excel, los intentos fallidos de entrar y las invitaciones sin correo. La pantalla y el nombre cambian en #602 (web) y #603 (app).

## Formato de la Bitácora (#599)

- **Código** `<entidad>.<verbo>` en `metadata.event`; la entidad en `target_type` y su id en `target_id`.
- **Tema** (`theme`): cada código declara el suyo junto al código, en `audit.ts`: `SALES` (Ventas), `CASH` (Caja), `INVENTORY` (Inventario), `PURCHASES` (Compras), `EXPENSES` (Gastos), `CATALOG` (Catálogo), `USERS` (Usuarios) o `BUSINESS` (Negocio). Se guarda en la fila al escribirla.
- **Secuencia** (`sequence`): número propio de la Bitácora, que da el orden real de escritura aunque varias filas de una transacción compartan la hora. La lista sale por secuencia, de la más nueva a la más vieja. Las filas anteriores a #599 no tienen tema ni secuencia (la migración `20261220120000_audit_logs_theme_and_sequence` no las toca) y salen después, por fecha.
- **Antes y después**: de un alta, todos los datos en `new_values`; de un borrado, todos en `old_values`; de un cambio, solo los campos que cambiaron, en los dos. Un guardado sin cambios no deja registro (`auditChange`).
- **Ids, no nombres ni correos.** Montos en número, fechas en ISO 8601. Los nombres se buscan al leer.
- **Datos personales**: los nombres, correos, teléfonos, direcciones y documentos de clientes, contactos de proveedores, personas y del negocio no se copian a la Bitácora (#600). Desde #601 tampoco el nombre de un vendedor, manual o de una persona: un vendedor manual también puede ser una persona, y la regla es una sola para los dos (`SELLER_PERSONAL_FIELDS` en `own-seller.ts`). La lectura muestra su nombre de hoy, buscado por su id. Si cambian, el registro dice qué campo cambió con `***` antes y después; si no, ese campo no aparece.
- Lo ya escrito no se reescribe. Un código que la lectura no conoce sale como «Hizo un cambio».

## Eventos

El nombre del evento va en `metadata.event`; `action` usa el valor más cercano del enum `audit_action`.

| Evento | Cuándo | Datos clave |
| --- | --- | --- |
| `auth.login` | Se crea una sesión (ingreso o registro) | IP y navegador |
| `auth.logout` | El usuario cierra sesión (no cuando la sesión vence) | IP y navegador |
| `auth.login_failed` | Un intento de entrar con correo y clave que no pasa (#601) | el motivo (`INVALID_CREDENTIALS`, `ACCESS_DENIED` o `UNKNOWN_USER`), IP y navegador; la persona y su negocio si el correo es de alguien. Nunca la clave ni el correo tecleado |
| `report.exported` | Se exporta a Excel un reporte, por la web o la API (#601, #631) | el reporte y sus filtros (`from`, `to`, `storeId`, `period` y, si el reporte los tiene, `categoryId`, `brandId`, `productId`, `paymentMethodId`, `lowStock`, `outOfStock`), con el id de la tienda |
| `invitation.created` | El propietario invita un correo | rol y tienda (desde #601; antes, el correo) |
| `invitation.cancelled` | El propietario revoca la invitación, o invita otra vez el mismo correo y la anterior queda cancelada (#402) | rol y tienda en `old_values` (desde #601; antes, el correo) |
| `invitation.accepted` | El invitado acepta | rol, tienda y quién invitó (`invitedBy`, su id); desde #601 sin el correo |
| `user.updated` | El propietario cambia el nombre, correo, foto, estado, rol o tienda de una persona (#600) | solo lo que cambió; nombre, correo y foto como `***` |
| `user.password_changed` | El propietario cambia la contraseña de un usuario (cierra sus sesiones y desconecta sus asistentes) | número de sesiones cerradas y de asistentes desconectados; nunca la contraseña |
| `user.removed` | El propietario da de baja a una persona (#402) | rol y tienda que tenía, en `old_values` (desde #600; antes en `new_values`) |
| `user.restored` | El propietario restaura a una persona dada de baja (#402), por la API | rol y tienda con que vuelve |
| `notice_preference.updated` | El propietario enciende o apaga su Aviso de vencimientos en «Mi perfil» (#812); guardar el mismo valor no deja registro | `dueNoticeEnabled` antes y después; el detalle de la Bitácora lo muestra como «Aviso por correo» con Sí o No (#863) |
| `assistant_connection.deleted` | Se desconecta un asistente (#600) | el `clientId`, el acceso y cuándo se conectó |
| `sale.created` | Se registra una venta, por la web, la app, la venta rápida, el asistente o al aprobar una sin stock (#599) | todos sus datos: número, estado, quién la vendió (`userId`), tienda, caja, turno, vendedor, cliente, fechas, nota, total, ítems (con su costo) y pagos |
| `sale.updated` | Ya no se escribe (#665); solo se leen los registros viejos | solo lo que cambió: cliente, estado, vencimiento, fecha de pago o nota |
| `sale.cancelled` | Se anula una venta | antes y después del estado, la fecha de anulación y la nota, y el motivo (desde #599; antes: número, total, estado anterior y motivo) |
| `sale.discount_applied` | El propietario vende por debajo del precio de lista | antes: el precio de lista de cada línea; después: el precio aplicado y la cantidad (desde #599; antes iban juntos en `new_values`) |
| `sale.price_raised` | El propietario vende por encima del precio de lista (#335) | igual que el descuento |
| `sale.approval_requested` | El administrador envía una venta sin stock para aprobación | todos los datos de la venta pendiente y lo que falta de stock (desde #599) |
| `sale.approval_approved` | El propietario aprueba una venta sin stock, al decidir o al vender él mismo | antes: el stock de cada producto con Entrada automática; después: la venta y esas entradas |
| `customer_collection.opened` | Se abre WhatsApp con el mensaje de cobro de un cliente (#903); no guarda el texto | cliente y día de Colombia |
| `sale_payment.created` | Se registra un abono (#599) | venta, medio de pago, monto, referencia, nota, fecha, turno y caja |
| `sale_payment.updated` | Se corrige un abono (#599); si no cambia nada, no se registra | solo lo que cambió |
| `sale_payment.deleted` | Se borra un abono (#599) | todos sus datos |
| `shift.opened` | Se abre un turno (#599) | caja, base, base propuesta y diferencia |
| `shift.counted` | Se cuenta el efectivo del cierre, también en el cierre forzado (#599) | antes y después del estado, contado, esperado, diferencia y si es forzado |
| `shift.closed` | Se cierra el turno (#599) | antes y después del estado, quién lo cerró, cuándo, la nota y si es forzado |
| `cash_movement.created` | Un ingreso o un retiro de caja, o la devolución del efectivo al anular (#599) | turno, caja, tipo, monto, motivo (y la venta en una devolución) |
| `stock_movement.created` | Una Entrada, una Salida o un Ajuste manual (#600) | producto, tienda, tipo, cantidad, stock anterior y nuevo, motivo y referencia |
| `stock_movement.deleted` | Se borra el último movimiento de un producto (#600) | antes: el movimiento y el stock que había; después: el stock que queda |
| `purchase.created` | Se registra una compra (#600) | proveedor, tienda, número, estado, fechas, total, nota e ítems (producto, cantidad, precio, subtotal) |
| `purchase.received` | Se recibe una compra (#394) | número de compra, total y, en `costChanges`, el costo promedio anterior y el nuevo de cada producto cuyo costo cambió (#598); si ninguno cambió, no lleva `costChanges`. La descripción los muestra con el nombre del producto |
| `purchase.cancelled` | Se cancela una compra pendiente (#394) | número de compra, total, motivo |
| `product.created` | Se crea un producto, por la web o la app (#600) | todos sus datos, con ids de categoría, marca y unidad |
| `product.updated` | Se edita, activa o desactiva un producto (#600) | solo lo que cambió |
| `product.deleted` | Se borra un producto, borrado lógico (#600) | todos sus datos |
| `<entidad>.created`, `.updated`, `.deleted` | Altas, cambios y borrados de `category`, `brand`, `unit_measure`, `payment_method`, `seller` y `customer` (Catálogo), `supplier` (Compras) y `store` (Negocio) (#600) | alta: todos sus datos; cambio: solo lo que cambió; borrado: todos sus datos. El nombre de un vendedor sale como `***` (#601) |
| `seller.created` al entrar | Al entrar, si a la persona le falta su vendedor propio en un negocio donde está activa, se crea y se registra en la misma transacción (#601). Lo normal es que ya exista y no se escriba nada | el `userId` y si está activo; el nombre como `***` |
| `cash_register.created`, `.updated` | Se crea o edita una caja; al crear una tienda, su Caja principal (#600) | igual que las demás entidades |
| `business_setting.created`, `.updated` | Se agrega o cambia un valor de la configuración del negocio (#600) | clave, valor, tipo y descripción; en un cambio, solo lo que cambió |
| `organization.created` | Se crea el negocio en el onboarding, por la web o la app (#600) | sus datos (correo como `***`), el giro y cuántos catálogos se sembraron |
| `expense.created` | El propietario registra un gasto (#579) | fecha, monto, ids de categoría, medio de pago y tienda (desde #600; antes, sus nombres), nota |
| `expense.updated` | El propietario corrige un gasto (#574); si no cambia nada, no se audita | solo los campos que cambiaron, con su valor anterior y el nuevo |
| `supplier_payment.created` | El propietario registra un pago o un anticipo a una compra (#763) | compra y su número, proveedor, fecha, monto, medio de pago, nota |
| `supplier_payment.updated` | El propietario corrige un pago (#764); si no cambia nada, no se audita | solo los campos que cambiaron, con su valor anterior y el nuevo |
| `supplier_payment.deleted` | El propietario borra un pago (#764), borrado lógico | cómo estaba: compra y su número, proveedor, fecha, monto, medio de pago, nota |
| `expense_category.created` | El propietario agrega una categoría de gasto (#576) | nombre y si está activa (desde #600) |
| `expense_category.updated` | Renombra, desactiva o activa una categoría de gasto (#576); si no cambia nada, no se audita | solo lo que cambió (nombre, activa), antes y después |
| `expense_category.deleted` | Borra una categoría de gasto sin gastos (#576), borrado lógico | nombre y si estaba activa |
| `expense.deleted` | El propietario borra un gasto (#574), borrado lógico | cómo estaba: fecha, monto, ids de categoría, medio de pago y tienda, nota |

Las ventas, compras y anulaciones que mueven inventario no generan `stock_movement.created`: ya quedan en `stock_movements` y en su propio registro.

Desde #600 ya no se escriben `product.price_changed` (lo cubre `product.updated`), `stock.adjusted` (lo cubren `stock_movement.created` y `.deleted`) ni `user.role_changed` (lo cubre `user.updated`). Desde #665 tampoco `sale.updated`: la web ya no edita una venta a mano; una venta se anula (`sale.cancelled`) o se cobra con abonos. Los registros viejos se siguen leyendo, y los gastos viejos con nombres en vez de ids también.

Los eventos `assistant.sale_created`, `assistant.payment_added`, `assistant.shift_opened` y `assistant.cash_movement_recorded` (#334) ya no se escriben desde #599: lo que hace el asistente queda con el mismo código que lo de una persona y el canal `ASSISTANT`. Los registros viejos se siguen leyendo.

## Canal

Cada fila dice en `metadata.channel` desde dónde se hizo (#358):

| Canal | Cuándo |
| --- | --- |
| `WEB` | Con una sesión de la web |
| `APP` | Con una sesión de la API (hoy, la app). Cuando la web pase a la API (spec 7) tendrá que identificarse para no quedar como `APP` |
| `ASSISTANT` | Un asistente por MCP; lleva además `metadata.assistant` (`clientId` y nombre) |

Las filas anteriores a #358 que no vienen de un asistente no tienen canal (`null`): no se puede saber si fueron de la web o de la app.

La pantalla solo señala el asistente: **Canal: Asistente** con el nombre y el dominio del `clientId`. El nombre lo elige el asistente; el dominio dice de dónde viene (#335).

## Las exportaciones (#601)

Exportar a Excel cualquiera de los 15 reportes que lo tienen escribe `report.exported` (tema Negocio) con `exportReport` de `@pos/core/report-exports`, en una transacción: valida el reporte, el rango y que la tienda sea del negocio, escribe el registro y solo entonces arma la respuesta. Si el registro falla, no hay archivo; si armar la respuesta falla, el registro se deshace. La web llama a `recordReportExport` y arma el Excel en el navegador solo con su 201; la API ofrece `POST /api/v1/reports/exports` para que un cliente haga lo mismo. Los dos dejan el mismo registro, cada uno con su canal (ADR 0066).

## La entrada, la salida y los intentos fallidos (#601)

Los escribe Better Auth fuera de nuestra transacción, así que van con `auditSafely` (ADR 0019): si la Bitácora falla, la persona entra o recibe su error igual. Un intento fallido es un `POST /sign-in/email` que responde 401 (clave equivocada o correo de nadie) o 403 (cuenta, negocio, membresía o tienda inactivos). Se guarda:

- Si el correo es de una persona: ella como actor y como objeto (`target_type` `user`), el negocio de su membresía (la activa o, si no hay, la primera, para que el propietario vea también los intentos de una persona suspendida) y el motivo.
- Si no es de nadie: sin actor ni negocio (solo la plataforma lo verá, #71) y el motivo `UNKNOWN_USER`.
- En los dos: IP y navegador. Nunca la clave ni el correo tecleado.

Los intentos que corta el límite por IP (429) no llegan a Better Auth y no se registran: no se comprobó ninguna clave.

## La pantalla (#602)

**Bitácora** en el menú de la web, solo del propietario (el administrador no la ve y, si entra a la ruta, vuelve al inicio). La ruta sigue siendo `/dashboard/audit`.

- **Lista:** por día (Hoy, Ayer, la fecha), de lo más reciente a lo más antiguo en el orden de la secuencia. Cada fila dice la hora, quién (con «Asistente (nombre, dominio)» si lo hizo uno), qué hizo, sobre qué (el tema) y los datos clave con el nombre de hoy. Se piden 30 y «Cargar más» trae las siguientes por cursor.
- **Filtros** (en la URL: `theme`, `who`, `from`, `to`): sobre qué (los ocho temas), quién (una persona, también una dada de baja, o el asistente) y fechas en días de Colombia (con los atajos de los reportes). Funcionan juntos y «Quitar filtros» los limpia. Un filtro sin resultados dice «No hay registros con estos filtros».
- **Detalle:** al tocar una fila se abre un panel con quién, cuándo, sobre qué y, por cada campo, el antes y el después (de un alta o un borrado, todos sus datos). Los ids salen como el nombre de hoy («Ya no existe» si se borró o es de otra organización); un turno sale como su caja y la fecha en que se abrió («Caja 2 · 18/12/2026, 9:30 a. m.»), sin enlace porque ni la web ni la app tienen una pantalla de un turno abierto; el motivo de un intento fallido («Clave equivocada») y el reporte exportado («Estado de resultados») salen con el mismo nombre que la descripción de la fila, de una sola fuente en el núcleo, y un código que no se conoce se lee como viene (#616). Los montos en pesos, las fechas en hora de Colombia y un dato personal como «Dato personal». Si el registro tiene una venta, un producto o una compra que aún existe, un botón abre su detalle.
- Un código que no se conoce, y un registro viejo sin código del formato nuevo, se leen «Hizo un cambio».
- Cuando no se encuentra lo afectado (un vendedor borrado, por ejemplo), la descripción de la fila dice «Dato personal» si su nombre es un `***`, y «—» si no tiene nombre; nunca los asteriscos (#603).

## La pantalla de la app (#603)

**Bitácora del negocio**, solo del propietario: una sección de la pestaña Más abre la pantalla (`/audit`). El administrador no ve la sección y, si llega a la ruta, vuelve al inicio (la API ya le responde 403). Es la misma Bitácora que la de la web ([ADR 0066](../../adr/0066-la-web-y-la-app-tienen-las-mismas-funciones.md)) sobre la misma API, con los mismos datos:

- **Lista:** por día (Hoy, Ayer, la fecha) de lo más reciente a lo más antiguo, con la hora, quién (igual que en la web: «Asistente (nombre, dominio)», «Persona eliminada», «Alguien sin sesión»), qué hizo, sobre qué y los datos clave. Se piden 30 y «Cargar más» trae las siguientes por cursor. Un registro sin código conocido se lee «Hizo un cambio».
- **Filtros** en una hoja que se abre con «Filtros (n)»: fechas (Desde y Hasta, DD/MM/AAAA, días de Colombia), sobre qué (los ocho temas) y quién (una persona, también una dada de baja, o el asistente). Se aplican juntos con «Aplicar» y «Quitar filtros» los limpia. Las personas salen de dos lecturas de `GET /api/v1/users` (las activas y desactivadas, y `status=deleted`). Una fecha mal escrita, o un Desde posterior al Hasta, no se aplica.
- **Detalle** en su pantalla (`/audit/[id]`): quién, cuándo, sobre qué, la descripción y, por cada campo, el antes y el después («—» donde no había nada); de un alta, «Datos guardados»; de un borrado, «Datos que tenía». Un dato personal sale como «Dato personal».
- **Enlace:** un botón «Ver la venta», «Ver el producto» o «Ver la compra» abre la pantalla de la app de esa venta, ese producto o esa compra. La app tiene las tres; sin `link` no hay botón.

Las pruebas están en `pos-system-app/src/features/audit/audit.test.tsx`.

## Consulta por la API

`GET /api/v1/audit-logs`, solo el propietario (403 al administrador). Del evento más reciente al más antiguo, en el orden de la secuencia, por cursor (`cursor`, `limit`), con filtros opcionales que se combinan:

| Filtro | Qué deja |
| --- | --- |
| `event` | Solo esa acción, como `sale.cancelled` |
| `theme` | Solo ese tema (`SALES`, `CASH`, `INVENTORY`, `PURCHASES`, `EXPENSES`, `CATALOG`, `USERS`, `BUSINESS`). Los registros anteriores a #599 no guardan tema: se reconocen por su código |
| `userId` | Solo lo que hizo esa persona |
| `channel` | Solo lo hecho por `WEB`, `APP` o `ASSISTANT` (el asistente) |
| `from`, `to` | Entre esos días, incluidos (`AAAA-MM-DD`, hora de Colombia) |

Cada entrada trae `createdAt`, `event`, `eventLabel`, `theme`, `themeLabel`, `description`, `user`, `channel` y `assistant`. No salen los valores guardados ni el id del objeto afectado (el de una invitación es el secreto de su enlace).

`GET /api/v1/audit-logs/{id}` (solo el propietario; 404 si el registro es de otra organización) añade:

- `changes`: por cada campo `{ field, label, before, after }` con el valor ya legible. `before` es `null` en un alta y `after` en un borrado.
- `link`: `{ type: 'sale' | 'product' | 'purchase', id, label }` de la venta, el producto o la compra afectada, o `null`. Nunca apunta a algo borrado ni de otra organización, ni a una invitación.

La lista de personas para el filtro «quién» es la de `GET /users`.

## Cómo se escribe

`audit(db, actor, evento, datos)` en `packages/core/src/adapters/prisma/audit.ts` (`@pos/core/audit`).

- En los cambios propios de la app se llama con el cliente de la transacción: si la auditoría falla, el cambio no se guarda.
- En sesiones, intentos fallidos e invitaciones, que escribe Better Auth, se usa `auditSafely`: un fallo se registra en el log y no tumba el ingreso ni la invitación. Es la única excepción (ADR 0019 y 0065).
- Un cambio se registra con `auditChange(db, actor, evento, datos, antes, después)`: compara los dos, guarda solo lo que cambió y no escribe nada si no cambió nada. `auditValues` pasa los decimales a número y las fechas a ISO.

Un código nuevo va en `EVENTS` de `audit.ts` con su acción y su tema, y su nombre y su descripción en español en `packages/core/src/adapters/prisma/audit-descriptions.ts`, que usan la web y la API (`@pos/core/audit-queries`). Los nombres de los campos y cómo se escribe cada valor en el detalle están en `audit-values.ts`. `bitacora-descriptions.test.ts` falla si un código no tiene nombre o no dice nada de lo hecho (salvo entrar y salir).

Las pruebas de la pantalla están en `pos-system-server/src/audit/bitacora-screen.db.test.ts` (filtros juntos, paginación por secuencia, detalle, 403 y aislamiento), `pos-system-client/src/app/dashboard/audit/features/audit-filters.test.ts` (la URL, el agrupado por día y el «quién») y `pos-system-client/e2e/audit-p0.spec.ts` (hacer una venta, filtrar por Ventas y abrir su detalle).

**Prueba de cobertura** (`pos-system-server/src/audit/bitacora-coverage.test.ts`): recorre cada función que exporta un adaptador del núcleo y falla si alguna no está clasificada como escritura con sus eventos, excepción de Better Auth, paso de otra escritura o lectura. Desde #601 no quedan pendientes: fuera de la regla solo están las excepciones de Better Auth, declaradas una por una en `BETTER_AUTH` con sus eventos (`createAuth`: entrada, salida, intentos fallidos y aceptación; `createInvitation` y `cancelInvitation`: las invitaciones). Ninguno de esos eventos puede ser de dinero ni escribirlo una escritura de la regla. La reparación del vendedor propio al entrar (`ensureOwnSellers`) sí registra en su transacción: es nuestra, no de Better Auth.

Desde #600 la prueba también lee el código: `write-sites.ts` recorre con el compilador de TypeScript los adaptadores del núcleo, `pos-system-client/src/actions` y `pos-system-server/src`, y anota cada función de primer nivel que llama a `create`, `update`, `upsert`, `delete` (y sus variantes) de un modelo o escribe SQL (`INSERT`, `UPDATE`, `DELETE`). La lista exacta está en `WRITE_SITES`: una escritura nueva, aunque sea dentro de una función ya clasificada, la hace fallar hasta que se revisa. Desde #601 cuenta las repetidas (una segunda `sale.update` en la misma función sale dos veces) y marca `sql:?` el SQL crudo que no es un texto literal.

Límites conocidos del lector: no ve una escritura hecha por un alias del modelo (`const sellers = tx.seller; sellers.create(…)`), ni el SQL guardado en una variable y pasado a `$executeRaw` con plantilla (`tx.$executeRaw(sentencia)` con `Prisma.sql` se marca `sql:?`, pero `` tx.$executeRaw`${sentencia}` `` no), ni una escritura en una función que no es de primer nivel de un archivo de las tres carpetas. La revisión del PR los cubre. Cada sitio debe ser una escritura clasificada, una función interna que lleva a una (`INNER_WRITES`) o una escritura de la web fuera del núcleo con sus eventos (`CLIENT_WRITES`). El servidor no puede tener sitios propios: escribe por el núcleo.

Las pruebas contra Postgres están en `pos-system-server/src/audit/bitacora-money.db.test.ts` (dinero), `bitacora-catalog.db.test.ts` (#600: cada familia con alta, cambio, borrado y guardado sin cambios, y una categoría creada por la API igual a la de la web, ADR 0066; desde #601 también el guardado sin cambios de gasto, categoría de gasto y estado de una persona, y el nombre del vendedor) y `bitacora-access.db.test.ts` (#601: exportaciones por la web y la API, la que falla sin archivo, entrada, salida, intentos fallidos, el vendedor reparado al entrar e invitaciones sin correo).

## Consulta en la base de datos

Para soporte, con el id de la organización:

```sql
SELECT a.sequence, a.created_at, u.name AS usuario, a.metadata->>'event' AS evento, a.theme,
       a.target_type, a.target_id, a.old_values, a.new_values
FROM audit_logs a
LEFT JOIN users u ON u.id = a.actor_user_id
WHERE a.organization_id = '<organization_id>'
ORDER BY a.sequence DESC NULLS LAST, a.created_at DESC
LIMIT 100;
```

## Fuera de alcance

Exportar la Bitácora, política de retención y que el administrador la vea. No existe la edición de una compra: no hay nada que registrar.
