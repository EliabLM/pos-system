# @pos/server

API del sistema POS: Node.js 24 LTS + Express 5 + TypeScript, con Clean Architecture y SOLID.

El plan de la migración está en `../docs/planning/migracion-3-proyectos.md` y las convenciones que se
exigen, en `../.opencode/skills/node-clean-architecture/` y `node-best-practices/`.

## Comandos

```bash
pnpm dev                # tsx watch, con recarga
pnpm build              # tsc → dist/
pnpm start              # node dist/server.js
pnpm lint               # ESLint (flat config, TS estricto)
pnpm typecheck          # tsc --noEmit
pnpm test               # vitest, sin base de datos
pnpm test:db            # supertest contra un PostgreSQL real (*.db.test.ts)
pnpm test:watch         # vitest en modo watch
pnpm contract:generate  # regenera openapi.json y los tipos de @pos/dto-types
```

El server importa `@pos/core` desde su `dist/`: después de editar el núcleo, corre
`pnpm --filter @pos/core build`. Las pruebas usan además `@pos/api-client`; compila todos los paquetes
desde la raíz con `pnpm -r --filter './packages/*' build`.

Salvo las excepciones del [ADR 0003](../docs/adr/0003-idempotencia-de-las-escrituras.md), una escritura se declara con `idempotent: true` (y `body`, `problems`) en `defineRoute()`, lee la clave con
`idempotencyKeyOf()` y corre su caso de uso dentro de `runIdempotent()` de `@pos/core/idempotency` (ADR 0003).

`test:db` necesita una base desechable en localhost, migrada y con los roles de
`scripts/db/rls-roles.sql`: `NODE_ENV=test`, `DATABASE_URL` con `pos_app` (aplica RLS, como en
producción), `DIRECT_URL` con el superusuario (fixtures) y `BETTER_AUTH_SECRET`. La CI la corre después
del seed.

## HTTP

| Ruta | Qué hace |
|------|----------|
| `/api/auth/*` | Better Auth (inicio y cierre de sesión, sesión), con el plugin de Expo. Es la única: la web inicia sesión aquí a través de su reenvío de `/api/*` (#669, ADR 0068), y `WEB_URL` es origen de confianza. Al iniciar sesión guarda en la sesión el canal, `WEB` si la petición viene de `WEB_URL` y `APP` si no; el vendedor propio, la Bitácora y cada acción lo toman de ahí, nunca de una cabecera. `get-session` no tiene límite por IP (la web la pide en cada action). Va antes del parser de JSON y conserva su propio formato de error. |
| `GET /api/v1/me` | `{ user, organization, role, store, features }` de la sesión. `features.paymentReceipts` es `true` solo para el propietario con almacenamiento de imágenes configurado (#824). |
| `GET` y `POST /api/v1/me/email-confirmation` | Si falta confirmar el correo para el Aviso de vencimientos (`email`, `verified`, `sent`, `available`, `needsConfirmation`, `stoppedBy`) y reenviar el enlace al propio correo, 3 por hora (429 con `Retry-After`, 409 si ya está confirmado y no está frenado, 503 sin llave de Resend o con el tope de correos del día alcanzado, #817). Con la dirección frenada por un rebote o una queja es «Intentar otra vez»: si el enlace sale, quita el freno y deja el correo sin confirmar (#816). **Solo el propietario** (#811) |
| `POST /api/v1/email-events` | Avisos de Resend (webhook firmado con Svix, `RESEND_WEBHOOK_SECRET`; pública y sin `Idempotency-Key`, #816): un rebote permanente, una queja o un envío suprimido (`email.suppressed`) de un correo de POS (etiqueta `app: pos`) frenan esa dirección, comparada exacta; lo demás responde 204 sin cambiar nada. 401 con la firma inválida, 422 si el cuerpo no es JSON, 503 sin la clave |
| `GET` y `PATCH /api/v1/me/notice-preferences` | Si recibo por correo el Aviso de vencimientos (`dueNoticeEnabled`, `email`, `available`) y encenderlo o apagarlo, solo el mío. **Solo el propietario**, el administrador recibe 403; sin `Idempotency-Key`; el cambio queda en la Bitácora (#812) |
| `GET` y `POST /api/v1/notice-unsubscribe?token=` | **Pública, sin sesión** (#813): el token firmado del enlace «Dejar de recibir este aviso» del correo del Aviso de vencimientos es la credencial. `GET` dice de qué negocio es (`organizationName`) y no cambia nada; `POST` (token en el cuerpo `{ token }` o en la dirección, que es la baja con un clic `List-Unsubscribe-Post` de RFC 8058: el cuerpo del formulario se ignora) apaga el aviso de esa persona en ese negocio y lo deja en la Bitácora a su nombre. Un token alterado, de un administrador o de una membresía que ya no es de propietario responde 404 igual, sin decir de quién era. Sin `Idempotency-Key`: repetirlo deja lo mismo |
| `POST /api/v1/organizations` | Crear mi organización (#357): `{ name, nit, businessType, email?, phone?, address?, city?, department?, taxId? }`, con `businessType` `liquor_store` o `shoe_store`. En una sola transacción: la organización, la membresía de propietario, su vendedor, el giro y los catálogos iniciales del giro (medios de pago sin «Crédito», #405); si algo falla no queda nada. 201 con la organización y la sesión ya trabaja en ella. Es la única ruta para quien no tiene organización: exige sesión (el token de un asistente es 401) y ninguna membresía, tampoco suspendida (403). 409 con el NIT de otro negocio, en cualquier formato y también con dos altas a la vez; 422 sin nombre, NIT o giro, o con un campo que no existe. Con límite propio, 429 con `Retry-After`: 10 intentos por hora, por persona y por IP. Las altas van de una en una: si en 5 s no llega su turno, o no hay una conexión libre de la base, 503 y se reintenta (#405). Sin `Idempotency-Key`: repetirla responde 403. |
| `GET /api/v1/products` | Productos de la organización por nombre, paginados. `search` (nombre, descripción, SKU, código de barras) y `status` (`active` por defecto, `inactive`, `all`; el administrador siempre recibe solo los activos). Cada uno trae precio, stock, stock mínimo e `imageUrl` absoluta: la de la API (`/api/v1/images/…`) con el bucket configurado; sin él, la de la web (`WEB_URL`), como antes de #347. `costPrice` solo para el propietario. `categoryId` y `brandId` (uuid) filtran por categoría, por marca o por las dos, combinados con `search` y `status` (#293). |
| `GET /api/v1/payment-methods`, `/sellers`, `/stores`, `/cash-registers`, `/categories`, `/brands` | Los catálogos de la venta (#295) y las categorías y marcas con que se filtran los productos (#293), por nombre y paginados con el mismo formato que productos. `search` (nombre) y `status` (como en productos; el administrador siempre recibe solo los activos, salvo en cajas, donde también puede pedir las inactivas de su tienda, #652). El administrador recibe solo su tienda y sus cajas (ninguna sin tienda asignada); el propietario, todas, y las cajas aceptan `storeId`. |
| `GET /api/v1/sellers/me` | El vendedor propio de quien tiene la sesión (`{ id, name, isActive, hasAccount }`), cualquier miembro; 404 «Tu usuario no tiene un vendedor propio…» si no tiene uno activo (#676). |
| `GET /api/v1/audit-logs` | La Bitácora, de lo más reciente a lo más antiguo, solo para el propietario (#358, #602). Filtros `event`, `theme` (`SALES`, `CASH`, `INVENTORY`, `PURCHASES`, `EXPENSES`, `CATALOG`, `USERS`, `BUSINESS`), `userId`, `channel` (`ASSISTANT` para lo que hizo el asistente), `from` y `to` (días de Colombia), todos a la vez, con `cursor` y `limit`. Cada entrada trae la acción y su descripción en español, el tema, quién la hizo y el canal. En el orden real de escritura (secuencia de la Bitácora); un código desconocido sale como «Hizo un cambio». La lista de personas para filtrar es `GET /users`. Ver [auditoría](../docs/features/auditoria/README.md). |
| `GET /api/v1/audit-logs/{id}` | El detalle de un registro (#602): `changes` con el antes y el después de cada campo ya legibles y con los nombres de hoy (`null` de un lado en un alta o un borrado) y `link` (`sale`, `product` o `purchase` con su id y su número o nombre; `null` si no hay o ya no existe). 404 si es de otra organización. Solo el propietario; el administrador recibe 403. |
| `GET /api/v1/reports/sales/detailed`, `/by-product`, `/by-category`, `/by-payment-method`, `/by-seller` | Los 5 reportes de ventas de la web, solo para el propietario (403 al administrador, #359). `from` y `to` (días de Colombia, ambos incluidos, entre 2000 y 2100 y con `to` como mucho 366 días después de `from`; 422 si no) y `storeId`; además `period` (`day`, `week`, `month`, `year`) en el detallado, `categoryId` por categoría y `paymentMethodId` por medio de pago. Montos en COP. Los números salen de `@pos/core/sales-reports`, igual que en la web. Ver [reportes](../docs/features/reportes/README.md). |
| `GET /api/v1/reports/financial/cash-flow`, `/profit-loss`, `/profitability` | Los 3 reportes financieros de la web, solo para el propietario (#360); `cash-flow` es Entradas y salidas de dinero: gastos y pagos a proveedores como salidas, sin los pagos con `storeId` (#771). `from`, `to` y `storeId`, con los mismos límites que los de ventas. Salen de `@pos/core/financial-reports`. Ver [reportes](../docs/features/reportes/README.md). |
| `GET /api/v1/reports/inventory/stock-status`, `/valuation`, `/rotation`, `/movements` | Los 4 reportes de inventario de la web, solo para el propietario (#360). Estado y valorización son el stock de hoy (`categoryId`, `brandId`, `productId`; el estado, además `lowStock` y `outOfStock`); rotación pide `from` y `to` con esos mismos filtros de producto; movimientos, `from`, `to`, `storeId` y `productId`. Salen de `@pos/core/inventory-reports`. |
| `POST /api/v1/reports/exports` | Registrar en la Bitácora la exportación a Excel de un reporte (#601): `{ report, filters }`, con `report` entre los 15 que tienen Excel (`sales.detailed`, `inventory.stock_status`…) y `filters` con `from`, `to` (días de Colombia; no van en `inventory.stock_status` ni `inventory.valuation`), `storeId` y `period` (solo `sales.detailed`). Escribe `report.exported` en una transacción; el cliente arma el archivo solo con el 201. 404 con una tienda ajena, 422 con un reporte sin Excel o un rango que falta, sobra o está al revés. Con `Idempotency-Key`. Solo el propietario. Ver [auditoría](../docs/features/auditoria/README.md). |
| `GET /api/v1/reports/<familia>/<reporte>/export` (15) | El Excel de cada reporte (#631, ADR 0067): `sales/detailed`, `sales/by-product`, `sales/by-category`, `sales/by-payment-method`, `sales/by-seller`, `financial/cash-flow`, `financial/profit-loss`, `financial/profitability`, `inventory/stock-status`, `inventory/valuation`, `inventory/rotation`, `inventory/movements`, `customers/top`, `customers/segments` y `customers/retention`, cada uno con el esquema de query de su reporte. Responde el `.xlsx` armado con las columnas y los encabezados de `@pos/core/report-columns` y las cifras de los mismos casos de uso del núcleo; escribe `report.exported` en la misma transacción, así que si el registro falla (500) no hay archivo. Sin `Idempotency-Key` (es una lectura que deja registro). 422 con un rango que falta o está al revés, 404 con una tienda ajena. Solo el propietario; el administrador recibe 403. |
| `GET /api/v1/reports/customers/summary`, `/top`, `/segments`, `/retention`, `/activity`, `/cohorts` | Los 6 reportes de clientes de la web, solo para el propietario (403 al administrador, #361). `from`, `to` y `storeId` como en los de ventas; `/cohorts` lee toda la historia y solo acepta `storeId`. Montos en COP y días de Colombia. Los números salen de `@pos/core/customer-reports`, igual que en la web. Ver [reportes](../docs/features/reportes/README.md). |
| `GET /api/v1/dashboard/kpis`, `/sales-by-period`, `/top-products`, `/cash-status`, `/stock-alerts` | El dashboard (#362), para cualquier miembro: el administrador solo con su tienda (403 si no tiene) y el propietario con todas o la que pida en `storeId`. Indicadores de hoy contra ayer, ventas por periodo, más vendidos, lo cobrado por medio de pago y alertas de stock con la media de 30 días, los días que faltan para agotarse y la severidad. Montos en COP y días de Colombia. Los números salen de `@pos/core/dashboard`, igual que en la web. Ver [dashboard](../docs/features/reportes/README.md#dashboard-362). |
| `GET /api/v1/unit-measures` | Unidades de medida por nombre, con `abbreviation`, paginadas y con `search` y `status` como los demás catálogos (#348). |
| `POST` y `PATCH /{id}` en `/categories`, `/brands`, `/payment-methods`, `/sellers`, `/unit-measures` | Crear y editar, solo del propietario (403), sin `Idempotency-Key`. `isActive: false` desactiva y `true` reactiva. Cuerpos: `{ name, description?, isActive? }` (categorías y marcas), `{ name, type, isActive? }` (métodos de pago), `{ name }` al crear un vendedor y `{ name?, isActive? }` al editarlo, `{ name, abbreviation, isActive? }` (unidades). 404 si es de otra organización o fue borrado; 409 con el nombre (o la abreviación) repetido; 422 con un campo inválido o un cambio vacío; 403 al editar el vendedor de una cuenta (se administra desde Usuarios). |
| `DELETE /api/v1/unit-measures/{id}` | Elimina (borrado suave) una unidad de medida, solo el propietario. 409 si algún producto la usa; 404 si es de otra organización o ya fue borrada. |
| `GET /api/v1/products/{id}` | Detalle de un producto de la organización: lo de la lista más descripción, categoría, marca, unidad y los atributos del giro (`alcoholGrade`, `volume`, `size`, `color`, `model`; `null` si no los tiene). 404 si es de otra organización o fue borrado; el administrador tampoco ve los inactivos. 422 si el id no es un UUID. `costPrice` solo para el propietario. |
| `POST /api/v1/products` | Crea un producto (#350), **solo el propietario**: `{ name, costPrice, salePrice }` obligatorios y `description`, `imageKey` (la `key` de `POST /images`), `sku`, `barcode`, `categoryId`, `brandId`, `unitMeasureId`, `minStock`, `currentStock` (stock inicial), `isActive`, `alcoholGrade`, `volume`, `size`, `color` y `model`. 201 con el detalle; 409 si el SKU o el código de barras ya existen en la organización; 422 si la imagen o una referencia no son de la organización, la imagen no está en el almacenamiento o llega un campo que no existe. Sin `Idempotency-Key`. |
| `PATCH /api/v1/products/{id}` | Edita lo que se envíe (los mismos campos menos `currentStock`; `null` vacía, `imageKey: null` quita la imagen), **solo el propietario**; `isActive` desactiva y reactiva. Un cambio de `salePrice` o `costPrice` queda en la auditoría con el anterior y el nuevo. La imagen reemplazada se borra del bucket si ningún producto la usa. 200 con el detalle; 404, 409 y 422 como al crear. |
| `DELETE /api/v1/products/{id}` | Elimina (borrado suave) un producto, **solo el propietario** (#639): 204; 409 con el mismo mensaje de la web si tiene compras o ventas; 404 si es de otra organización o ya fue eliminado. Deja `product.deleted` en la Bitácora. Sin `Idempotency-Key`. |
| `POST /api/v1/images` | Sube la imagen de un producto (#347, ADR 0005): multipart con el campo `file`, **solo el propietario**, bajo su organización. JPG, PNG o WebP por su contenido; se guarda en WebP (1600 px, < 400 KB) en el bucket. `201 { key, url }`. 401, 403 (administrador), 400 sin archivo, 411 sin `Content-Length`, 413 sobre `MAX_IMAGE_UPLOAD_MB`, 415 si no es imagen, 422 si supera 24 megapíxeles o no se puede procesar, 429 pasadas 60 subidas por hora en la organización (`Retry-After`) y 503 sin bucket. Sin `Idempotency-Key`. `uploadImage()` de `@pos/api-client`. |
| `DELETE /api/v1/images/{key}` | Descarta una imagen recién subida (#670), **solo el propietario**: la borra del almacenamiento si ningún producto la usa; si ya la usa uno, no hace nada. 204; 404 con una clave inválida o de otra organización; 403 al administrador; 503 sin almacenamiento. Sin `Idempotency-Key`. `discardImage()` de `@pos/api-client`. Sin las variables `S3_*`, la API guarda las imágenes en la carpeta `UPLOADS_DIR` si está definida. |
| `GET /api/v1/images/{key}` | La imagen (`image/webp`), pública por su clave `<organización>/products/<uuid>.webp` (con sus `/`); cualquier otra forma es 404. `Cache-Control` inmutable, `ETag` y 304, `nosniff`, `Cross-Origin-Resource-Policy: cross-origin`. 503 sin bucket. |
| `GET /api/v1/stores/{id}` | Una tienda; el administrador solo la suya, el resto 404 (#677). `GET /stores` acepta `includeDeleted=true` (solo el propietario) para traer también las eliminadas. |
| `POST /api/v1/stores`, `PATCH /api/v1/stores/{id}` | Crear una tienda (`{ name, address, description?, city?, department?, phone?, saleNumberPrefix?, isActive? }`) con su «Caja principal» en la misma transacción, y editarla, desactivarla o reactivarla (`isActive`). Sin `saleNumberPrefix` (o en blanco) el prefijo sale del nombre (ADR 0020); después no cambia. **Solo el propietario**. 409 con el nombre repetido, 404 si es de otra organización (#349) |
| `DELETE /api/v1/categories/{id}`, `/brands/{id}`, `/payment-methods/{id}` | Borrar (baja: sale de las listas; lo que ya lo usa lo conserva), sobre la regla del núcleo que usa la web. **Solo el propietario**; 404 si es de otra organización o ya fue borrado (#651). `GET /unit-measures` trae además `productCount`, los productos sin borrar que usan cada unidad |
| `DELETE /api/v1/stores/{id}` | Borrar una tienda (baja: queda desactivada y sale de las listas). **Solo el propietario**. 409 si tiene ventas, con el mismo mensaje de la web; 404 si es de otra organización (#650) |
| `POST /api/v1/cash-registers`, `PATCH /api/v1/cash-registers/{id}` | Crear una caja (`{ storeId, name }`) y renombrarla, desactivarla o reactivarla (`{ name?, isActive? }`). **Solo el propietario**. No hay ruta que borre una caja. 409 con el nombre repetido en la tienda, 404 si la tienda o la caja son de otra organización o la tienda se borró |
| `GET /api/v1/suppliers/{id}/statistics` y `/purchases` | Las cifras de compras al proveedor (sin las canceladas) y su historial, de la más reciente a la más antigua, por cursor (#646). Las mismas de la web (`@pos/core/supplier-purchases`). **Solo el propietario**. |
| `GET` y `POST /api/v1/suppliers`, `PATCH` y `DELETE /api/v1/suppliers/{id}` | Proveedores por nombre, paginados (`search` en nombre, contacto, correo, teléfono y NIT; `status`), crear, editar, desactivar, reactivar y eliminar (#653). **Solo el propietario**, también leer. 409 con el NIT o el correo de otro proveedor de la organización; 422 al eliminar uno con compras |
| `GET /api/v1/users`, `GET /api/v1/users/{id}` | Personas de la organización por nombre, paginadas, con rol, tienda, estado (`ACTIVE`, `INACTIVE`, `DELETED`) y `emailVerified`. Filtros `search` (nombre y correo), `role`, `storeId` y `status` (sin él, activas y desactivadas; `deleted`, las dadas de baja). Nunca traen la contraseña. **Solo el propietario**; 404 si la persona es de otra organización (#355) |
| `PATCH /api/v1/users/{id}` | Editar `name`, `email`, `isActive`, `role` y `storeId` (tienda activa de la organización, 422 si no). 422 si el propietario se quita su rol, 403 sobre otro propietario, 409 si cambia nombre, correo o estado de quien también está en otra organización o con un correo ya usado. **Solo el propietario** |
| `POST /api/v1/users/{id}/password` | `{ password }` con la política del registro; 204, cierra todas las sesiones de la persona (#176) y desconecta sus asistentes de la organización (#449). 403 para un propietario, 409 si está en otra organización. **Solo el propietario** |
| `DELETE /api/v1/users/{id}`, `POST /api/v1/users/{id}/restore` | Dar de baja: en una transacción marca la persona y su membresía, desactiva su vendedor (#90), cierra sus sesiones y revoca sus asistentes de la organización (#336); 409 si tiene ventas o movimientos de stock o está en otra organización, 422 sobre sí mismo, 403 sobre otro propietario. Restaurar reactiva persona, membresía y vendedor; los asistentes se conectan de nuevo. 200 con la persona. **Solo el propietario**, sin `Idempotency-Key` (ADR 0003) |
| `GET /api/v1/invitations` | Invitaciones pendientes y vigentes de la organización, la más reciente primero (`{ data }`, sin paginar: hay como mucho 100). Cada una con `id`, `email`, `role` (siempre `ADMIN`), `store`, `expiresAt` y `url`. El `id` es el secreto del enlace `<web>/invitacion/{id}`, que `url` trae armado con `WEB_URL` para la app. **Solo el propietario** (#356) |
| `POST /api/v1/invitations` | Invita un correo como administrador de una tienda: `{ email, storeId }`, los dos obligatorios; 201 con la invitación, válida 7 días. No envía correos: el propietario comparte el enlace. Reinvitar cancela la pendiente anterior. 409 si el correo ya pertenece a la organización (si fue dado de baja, se restaura desde Usuarios); 422 si la tienda no es de la organización, está inactiva o borrada, o llega otro campo (como `role`). Se acepta con `POST /api/auth/organization/accept-invitation` y la persona queda como administrador de esa tienda. **Solo el propietario**, sin `Idempotency-Key` (ADR 0003) |
| `DELETE /api/v1/invitations/{id}` | Cancela una invitación pendiente (204): su enlace deja de servir. 404 si es de otra organización o ya no está pendiente. El `id` no aparece en los registros de la API. **Solo el propietario** |
| `GET /api/v1/invitations/{id}/preview` | Sin sesión: a qué organización, correo y tienda invita un enlace (`{ id, email, organizationName, storeName }`), para la página `/invitacion/{id}` de la web (#676). El `id` secreto del enlace es la credencial; 404 con el mismo aviso si venció, se revocó o ya se usó. El `id` no aparece en los registros. |
| `GET /api/v1/stock-movements` | Movimientos de stock del más reciente al más antiguo, paginados por cursor, o por número de página con `page` (desde 1, sin `cursor`; #673). Cada uno trae el SKU y la `imageUrl` del producto y el correo de quien lo registró. Filtros `productId`, `type` (`IN` Entrada, `OUT` Salida, `ADJUSTMENT` Ajuste), `userId`, `search` (motivo, referencia o nombre del producto, #640) y `from`/`to` (días de Colombia, AAAA-MM-DD), con `summary.count` de lo filtrado. Cada uno con el stock anterior y el nuevo, el producto y quién lo registró. **Solo el propietario**, también leer (#352) |
| `GET /api/v1/stock-movements/{id}` | Un movimiento con `source` (la venta o la compra que lo generó, con su número) y `deletion` (si `DELETE` lo aceptaría y, si no, por qué) (#640). 404 si es de otra organización. **Solo el propietario** |
| `POST /api/v1/stock-movements/entries`, `/exits`, `/adjustments` | Entrada, Salida y Ajuste de uno o varios productos (`{ items: [{ productId, quantity }], reason?, reference?, storeId? }`, hasta 500), con `Idempotency-Key` obligatoria. La Entrada y la Salida son relativas; la Salida responde 409 con `shortages` si a algún producto no le alcanza y no mueve ninguno. El Ajuste fija la cantidad contada (0 vale) y no repite producto. Cada movimiento queda en la auditoría. **Solo el propietario**. 422 si un producto o la tienda no son de la organización, si el stock pasaría de 2.147.483.647 unidades o si el motivo es el reservado `Entrada automática por venta sin stock` (#394) |
| `DELETE /api/v1/stock-movements/{id}` | Borra el último movimiento de su producto y le devuelve el stock que tenía antes, con el producto bloqueado y auditoría; `200 { productId, currentStock }`. 409 si no es el último o si no se registró a mano: lo que escribe una venta, su anulación, una compra o la Entrada automática por venta sin stock no se borra (#394); 404 si es de otra organización. **Solo el propietario** |
| `GET /api/v1/purchases`, `GET /api/v1/purchases/{id}` | Compras de la más reciente a la más antigua, por cursor, con `status` (`PENDING`, `RECEIVED`, `CANCELLED`), `supplierId`, `paymentStatus` (`PAID`, `OWING`, `NO_PAYMENT_DATA`), `overdue` (`true`: solo las que tienen una cuota vencida, #765), `from` y `to` (días de compra, hora de Colombia); cada compra trae `paid`, `balance`, `paymentStatus` (#763) y `overdue` (lo vencido, #765), y el detalle, además, `plan`, `installments` (cada cuota con su fecha, valor, lo que le falta y si está pagada, vencida o por venir) y `nextInstallment`, el proveedor, los productos con su costo y sus pagos. **Solo el propietario** (#353) |
| `POST /api/v1/purchases`, `POST /api/v1/purchases/{id}/receive` | Crear una compra pendiente (`{ supplierId, purchaseDate?, notes?, items: [{ productId, quantity, unitCost }] }`; el número `COMP-AAAAMMDD-0001` y el total los pone el servidor) y recibirla (cada producto suma su cantidad como una Entrada y su costo pasa a ser el costo promedio, línea por línea y en orden, con 2 decimales; con stock 0, el de la línea, #598). Al recibir, la respuesta trae `belowCost`: los productos de esa compra que quedaron con Precio bajo el costo, el que más pierde primero, con `id`, `name`, `previousCost`, `costPrice`, `salePrice`, `lossPerUnit` y `alreadyBelowCost` (#659). Al recibir, el cuerpo es opcional: `{ payment?: { paymentMethodId, amount? }, plan?: { frequency, installmentAmount?, firstDate } }` (#766). Con `payment` y sin `amount` se paga lo que falta después de los anticipos («Pagada completa»); con `amount`, un pago inicial. El `plan` cubre lo que queda después del pago. Recepción, pago y plan se guardan en una sola transacción: si algo falla no queda ninguno (422 con un pago mayor que lo que falta, medio inactivo o de crédito, o plan inválido; 409 con un plan sobre una compra ya pagada). Sin cuerpo (una versión anterior de la app) la compra queda debiendo lo que falta, sin plan. Las dos con `Idempotency-Key`. 409 al recibir una compra que no está pendiente. 422 si el total de la compra pasa de 9.999.999.999,99, si al recibirla el stock pasaría de su máximo o si uno de sus productos fue eliminado (el mensaje dice cuál). Recibir y cancelar quedan en la auditoría (#394); la recepción, con el costo anterior y el nuevo de cada producto cuyo costo cambió. **Solo el propietario** |
| `GET /api/v1/accounts-payable`, `/accounts-payable/suppliers`, `GET /api/v1/suppliers/{id}/accounts-payable` | Cuentas por pagar (#768): el resumen (`total`, `overdue`, `overdueSuppliers`, `suppliers`, `upcoming`), los proveedores con saldo por páginas (los vencidos primero) y la ficha de un proveedor con lo que se le debe, sus otras compras y sus pagos. Las cifras salen de `@pos/core/payable-figures`, las mismas en las tres. **Solo el propietario** |
| `POST /api/v1/purchases/{id}/cancel` | Cancelar una compra pendiente con `{ reason }`, que queda en sus notas (`CANCELADO: …`). 409 si ya está cancelada, si fue recibida o si tiene pagos (#763): para deshacer una recibida se registra una Salida o un Ajuste. Sin `Idempotency-Key`. **Solo el propietario** |
| `POST /api/v1/purchases/{id}/payments` | Registrar un pago a proveedor de una compra (`{ paymentDate?, amount, paymentMethodId, notes? }`), con `Idempotency-Key` (#763): 201 con `{ payment, purchase }`. Sin caja, turno ni tienda. Una recibida acepta hasta su saldo por pagar; una pendiente, anticipos hasta el total menos los anticipos. 422 con monto 0 o mayor, fecha futura (hora de Colombia), medio de pago inactivo o de crédito; 409 si la compra está cancelada o no tiene datos de pago. Deja `supplier_payment.created` en la Bitácora. **Solo el propietario** |
| `PATCH` y `DELETE /api/v1/purchases/{id}/payments/{paymentId}` | Corregir o borrar un pago a proveedor (#764), sin `Idempotency-Key`. `PATCH` `{ paymentDate?, amount?, paymentMethodId?, notes? }` aplica las reglas de registrar solo a lo que cambia (el pago conserva su medio aunque esté inactivo; el monto no deja la compra pagada de más) y responde 200 con `{ payment, purchase }`; `DELETE` es lógico y responde 200 con la compra y su saldo nuevo. Dejan `supplier_payment.updated` (solo lo que cambió; sin cambios no hay registro) y `supplier_payment.deleted` (cómo estaba). 404 si el pago está borrado, es de otra compra o de otra organización. **Solo el propietario** |
| `POST` y `DELETE /api/v1/purchases/{id}/payment-plan` | Definir, cambiar o quitar el plan de pagos de una compra recibida (#765): `{ frequency, installmentAmount?, firstDate }`, con `frequency` `ONCE`, `WEEKLY`, `BIWEEKLY` (15 días) o `MONTHLY` (conserva el día; si el mes no lo tiene, el último) y la primera fecha que puede ser pasada. Solo se guarda la regla; las cuotas cubren el saldo de ese momento y las calcula `@pos/core/payment-plan`. 200 con la compra. 422 sin valor de cuota (salvo `ONCE`), con fecha inválida o más de 120 cuotas; 409 si la compra está pendiente, cancelada, pagada o sin datos de pago. Sin `Idempotency-Key`. Deja `payment_plan.created`, `.updated` o `.removed` en la Bitácora; quitar un plan que no existe no cambia nada. **Solo el propietario** |
| `GET /api/v1/expenses`, `POST /api/v1/expenses`, `PATCH` y `DELETE /api/v1/expenses/{id}` | Gastos del negocio (#579, [ADR 0063](../docs/adr/0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)): la lista va del día del gasto más reciente al más antiguo, por cursor, con `from` y `to` (días de Colombia), `categoryId` y `storeId` (`none` trae solo los de todo el negocio; 422 si `from` es posterior a `to`), y trae en `summary` la cantidad y el total de todo lo filtrado. Registrar (`{ expenseDate?, categoryId, amount, paymentMethodId, storeId?, notes? }`, con `Idempotency-Key`) no pide caja ni turno y queda en la auditoría; 422 con monto de cero o menos o con más de dos decimales, fecha futura en Colombia, medio inactivo o de tipo crédito, categoría inactiva o tienda de otra organización. Editar (#574) cambia lo que se envíe (`expenseDate`, `categoryId`, `amount`, `paymentMethodId`, `storeId` o `null`, `notes` o `null`) con las mismas reglas, pero un gasto conserva la categoría, el medio o la tienda que no cambia aunque estén inactivos; un cuerpo vacío es 422 y queda en la auditoría solo con lo que cambió. Borrar es lógico (200 `{ id }`): deja de verse y de contar, y queda en la auditoría. Ninguno de los dos lleva `Idempotency-Key`; un gasto borrado o de otra organización es 404. **Solo el propietario** |
| `GET`, `POST` y `PATCH`/`DELETE /{id}` de `/api/v1/expense-categories` | Categorías de gasto. La lista va por nombre, por cursor, con `status` (`active` por defecto, `inactive`, `all`; #579). `POST { name }` agrega (409 si el nombre ya existe, sin distinguir mayúsculas); `PATCH` renombra, desactiva o activa (`{ name?, isActive? }`; el nombre nuevo sale también en los gastos viejos) y `DELETE` borra solo una sin gastos (409 si los tiene: desactívala). Sin `Idempotency-Key` y con la Auditoría en la misma transacción (#576). **Solo el propietario** |
| `GET /api/v1/business-config` | `{ businessType, settings }`: el giro (`liquor_store`, `shoe_store` o `null`) y las claves de la configuración. Cualquier miembro lee el giro; quien no es propietario recibe en `settings` solo `business_type` |
| `POST /api/v1/business-config/settings`, `PATCH /api/v1/business-config/settings/{key}` | Crear una clave (`{ key, value, type?, description? }`) o cambiar su valor (`{ value }`). **Solo el propietario**. `business_type` responde 403: el giro se fija en el alta. 409 con una clave repetida |
| `GET /api/v1/customers` | Clientes de la organización por nombre y apellido, paginados como los productos. `search` (nombre, apellido, documento, teléfono y correo; cada palabra debe coincidir) y `status` (como en productos; el administrador siempre recibe solo los activos). Trae identificación y contacto; lo que debe está en `/customers/{id}/balance`. |
| `GET /api/v1/customers/{id}` | Detalle de un cliente: lo de la lista más dirección, ciudad y departamento. 404 si es de otra organización o fue borrado; el administrador tampoco ve los inactivos. |
| `POST /api/v1/customers` | Crea un cliente, **el propietario o el administrador**, como en la web (#645). Queda activo; `firstName` y `lastName` obligatorios, lo vacío queda sin dato. Con `Idempotency-Key`. 409 si otro cliente tiene ese documento o ese correo. Deja `customer.created` en la Bitácora. |
| `PATCH /api/v1/customers/{id}` | Edita, desactiva (`isActive: false`) o reactiva, **solo el propietario**. Sin `Idempotency-Key`. A un desactivado no se le vende. |
| `DELETE /api/v1/customers/{id}` | Borrado suave, **solo el propietario**: 422 si tiene ventas (se desactiva en su lugar). Sin `Idempotency-Key`. |
| `GET /api/v1/customers/{id}/statistics` y `/purchases` | Las cifras de compras del cliente (sin las anuladas, con sus 5 productos favoritos) y su historial de ventas, de la más reciente a la más antigua y con las anuladas, por cursor (#646). Las mismas de la web (`@pos/core/customer-purchases`). **Solo el propietario**. |
| `GET /api/v1/customers/{id}/balance` | Saldo por cobrar del cliente (`balance`), sus ventas a crédito con saldo (`sales`, de la que vence primero a la última, con `overdue`) y sus últimos 50 abonos (`payments`). El propietario ve las de todas las tiendas; el administrador, las de la suya. 404 con las mismas reglas del detalle |
| `GET /api/v1/shifts/current` | El turno abierto o en cierre de quien pregunta (`{ shift, lastSellerId, movements }`, `shift` `null` si no tiene; `lastSellerId` es el vendedor de la última venta del turno y `movements` sus retiros, ingresos y devoluciones, del más antiguo al más reciente, #672): estado, caja, tienda, responsable, apertura, base, último cierre de la caja, diferencia de apertura y, solo en cierre, el arqueo (`count`: contado, esperado y descuadre). |
| `GET /api/v1/shifts/options` | Cajas activas donde abrir un turno, por tienda y nombre, cada una libre o con su turno abierto y quién lo abrió, y lo contado en su último cierre (referencia). El administrador recibe las de su tienda (403 sin tienda asignada); el propietario todas, o las de `storeId`. |
| `POST /api/v1/shifts` | Abre un turno con `{ cashRegisterId, base }` y `Idempotency-Key` obligatoria (ADR 0003). 201 con el turno; 404 si la caja no es de la organización o está inactiva, 403 si el administrador elige una caja de otra tienda, 409 si la caja ya tiene turno abierto o la persona ya tiene uno (también con dos aperturas a la vez). Misma clave y cuerpo: la misma respuesta sin abrir otro; otro cuerpo: 422. |
| `GET /api/v1/shifts/current/summary` | Cómo va el turno abierto de quien pregunta (`{ summary }`, `null` si no tiene): total de ingresos, total de retiros y número de ventas sin las anuladas. No trae el efectivo esperado: el conteo del cierre es ciego. |
| `POST /api/v1/shifts/{id}/movements` | Registra un retiro (`WITHDRAWAL`) o un ingreso (`DEPOSIT`) con `{ type, amount, reason }` y `Idempotency-Key`. Solo el responsable del turno (403 para los demás, también el propietario en un turno ajeno; 404 en otra organización); 409 si el turno está cerrado o en cierre («Este turno está en cierre»); 422 si el monto no es mayor que cero, falta el motivo o el retiro dejaría el efectivo esperado en negativo. No hay rutas para editar ni borrar. |
| `POST /api/v1/shifts/{id}/count` | Primer paso del cierre, con `{ countedCash }` e `Idempotency-Key`: guarda el conteo (fijo), pasa el turno a en cierre y devuelve esperado y descuadre. 403 si no es el responsable ni el propietario, 404 de otra organización, 409 si ya está en cierre o cerrado. |
| `POST /api/v1/shifts/{id}/close` | Segundo paso, con `{ note }` e `Idempotency-Key`: cierra con el conteo guardado. 422 sin nota cuando hay descuadre o si se envía otro campo (como un monto), 409 si aún no se contó o ya está cerrado. Si lo cierra el propietario un turno ajeno, queda forzado. Cancela las ventas pendientes de aprobación del turno («Turno cerrado sin aprobación») y responde cuántas en `cancelledPendingSales` (#329). |
| `GET /api/v1/shifts/unclosed` | Turnos abiertos o en cierre de toda la organización (`{ data }`), del más antiguo al más reciente, con el mismo formato que el turno actual (el arqueo solo en los que están en cierre). Solo el propietario: 403 para el administrador. |
| `POST /api/v1/shifts/{id}/force-close` | Cierre forzado, solo del propietario sobre un turno ajeno, con `Idempotency-Key`. Turno abierto: `{ countedCash, note }`, cuenta y cierra en una operación (422 sin `countedCash`, o sin nota si hay descuadre; entonces no guarda nada). Turno en cierre: `{ note }`; enviar `countedCash` es 422, no se recuenta. 403 para el administrador, 404 de otra organización, 409 si es el turno propio o ya está cerrado. Como `/close`, cancela las ventas pendientes del turno y responde `cancelledPendingSales`. |
| `GET /api/v1/shifts` | Historial de turnos, del más reciente al más antiguo, paginado: los suyos para el administrador, todos para el propietario. Filtros `date` (día de apertura `AAAA-MM-DD`, hora de Colombia) y `cashRegisterId`. Un turno en cierre trae su `count`, para cerrarlo a la fuerza sin volver a contar (#672). |
| `GET /api/v1/shifts/{id}/report` | Reporte de cierre: arqueo (base y diferencia de apertura, esperado, contado, descuadre, nota, marca de forzado), cobros por medio de pago, retiros, ingresos y devoluciones, número de ventas y ventas anuladas. 409 si el turno no está cerrado (abierto o en cierre), 403 si es de otro administrador, 404 si es de otra organización. |
| `GET /api/v1/sales` | Ventas de la más reciente a la más antigua (`cursor`, `limit`): las de su tienda para el administrador, todas para el propietario. Filtros `from`, `to` (`AAAA-MM-DD`, hora de Colombia), `status` (`PAID`, `CREDIT` incluye las vencidas, `OVERDUE`, `CANCELLED`) y `storeId` (el administrador que pide otra tienda recibe 403) |
| `POST /api/v1/opening-balances` | Anotar un saldo inicial (#767): `{ supplierId, amount, date, notes?, plan? }`, con `Idempotency-Key`. Es una compra recibida sin productos (`kind: OPENING_BALANCE`, número `SALDO-AAAAMMDD-0001`): no mueve el stock ni el costo promedio, y sus pagos y su plan van por `/purchases/{id}/payments` y `/payment-plan` como los de una compra. 201 con la compra. 422 con monto 0 o menos, fecha futura (Colombia) o proveedor que no existe (uno desactivado sí vale). Deja `opening_balance.created`. `GET /purchases` no los trae salvo con `kind=OPENING_BALANCE`. **Solo el propietario** |
| `PATCH` y `DELETE /api/v1/opening-balances/{id}` | Corregir (`{ amount?, date?, notes? }`) o borrar un saldo inicial, sin `Idempotency-Key`. El monto no baja de lo ya pagado (422); borrar exige que no tenga pagos (409). Dejan `opening_balance.updated` (solo lo que cambió) y `.deleted`. 404 si no es un saldo inicial de la organización. **Solo el propietario** |
| `POST` y `DELETE /api/v1/purchases/{id}/still-owed` | Todavía la debo (#767): una compra recibida Sin datos de pago pasa a sumar su total y admite pagos y plan; `DELETE` la devuelve a Sin datos de pago, sin plan, mientras no tenga pagos (409 si los tiene o si no estaba marcada). Dejan `purchase.still_owed` y `.still_owed_undone`. **Solo el propietario** |
| `POST /api/v1/purchases/{id}/discounts` | Rebaja del proveedor (#770): `{ amount, reason }` sobre una compra recibida o un saldo inicial, con `Idempotency-Key`. Baja el saldo por pagar sin ser un pago (no cambia stock, costo promedio, caja ni reportes de dinero); con plan, cambian las últimas cuotas. El día es hoy en Colombia. 201 con `{ discount, purchase }`. 422 con monto de cero o menos, mayor que el saldo o con más de dos decimales, o sin motivo; 409 si la compra está pendiente, cancelada o sin datos de pago. Deja `supplier_discount.created`. **Solo el propietario** |
| `PATCH` y `DELETE /api/v1/purchases/{id}/discounts/{discountId}` | Corregir (`{ amount?, reason? }`, el monto llega hasta el saldo más la propia rebaja) o borrar una rebaja, sin `Idempotency-Key`. Dejan `supplier_discount.updated` (solo lo que cambió) y `.deleted`. Borrar un saldo inicial con rebajas y deshacer «Todavía la debo» con rebajas responden 409. **Solo el propietario** |
| `POST /api/v1/payment-receipts` | Sube la foto de un soporte de pago (#824, ADR 0072): multipart `file`, el mismo procesado, límite (`MAX_IMAGE_UPLOAD_MB`) y cupo de 60 subidas por hora que `POST /images`, contados juntos. 201 `{ key }` en `<organizationId>/payment-receipts/`; 503 sin almacenamiento. **Solo el propietario** |
| `POST /api/v1/purchases/{id}/payments/{paymentId}/receipts` y `DELETE …/receipts/{receiptId}` | Enlaza (`{ key }`) o quita un soporte del pago ya guardado, sin `Idempotency-Key`; responden `{ receipts }`. Enlazar dos veces la misma foto responde 200 sin duplicarla; la cuarta, 409 «Un pago lleva como máximo 3 soportes», contada con las compras del pago bloqueadas (ADR 0010). En un pago repartido, la foto va a todas sus partes y quitarla la quita de todas (bloquea las compras de todas las partes, un registro de Bitácora por parte). Clave que no existe, de otra organización o de producto: 422. Dejan `supplier_payment.receipt_added` y `.receipt_removed`, sin la imagen ni su dirección. **Solo el propietario** |
| `GET /api/v1/payment-receipts/{id}` | Sirve la foto (`image/webp`) con `Cache-Control: private, no-store`, solo a un propietario con sesión: 401 sin sesión, 403 al administrador, 404 si es de otra organización o ningún pago vivo la enlaza. `GET /images/{key}` nunca la sirve |
| `POST /api/v1/sales/{id}/payments` | Registrar un abono con `Idempotency-Key`, en el turno abierto de quien llama: `{ paymentMethodId, amount, reference?, notes? }`. 201 con la venta; al completar el saldo queda `PAID`. 409 sin turno abierto o con el turno en cierre; 403 si el administrador abona una venta de otra tienda; 404 si es de otra organización; 422 si supera el saldo por cobrar, con el medio «Crédito» o a una venta anulada |
| `PATCH` y `DELETE /api/v1/sales/{id}/payments/{paymentId}` | Corregir (`{ amount?, reference?, notes? }`) o borrar un abono, con `Idempotency-Key`; 200 con la venta. Solo con su turno abierto (409 en cierre o cerrado) y el administrador solo en su propio turno y en ventas de su tienda (403). 422 si dejaría saldo en una venta sin vencimiento (se anula) o si se edita un pago antiguo con el medio «Crédito» |
| `GET /api/v1/sales/{id}` | Una venta con productos, pagos, saldo por cobrar, vendedor y cliente; 404 si es de otra organización o, para el administrador, de otra tienda |
| `POST /api/v1/sales` | Crear venta con `Idempotency-Key`, en el turno abierto de quien llama y en la tienda de ese turno: `{ sellerId, customerId?, status, dueDate?, saleDate?, notes?, items, payments }`. `PAID`: los pagos suman exactamente el total; `CREDIT` (venta a crédito): exige `dueDate` (`AAAA-MM-DD`) y los pagos son el pago inicial, sin pasar del total. El medio de pago «Crédito» es 422. El administrador vende a precio de lista: otro `unitPrice` es 403 («El precio de … cambió»); el propietario lo cambia y la rebaja queda auditada. 201 con la venta (número, pagos, `paid` y `balance`, el saldo por cobrar); 409 sin turno abierto, con el turno en cierre o sin stock (con `shortages`: lo que falta por producto). El propietario la repite con `approveWithoutStock: true` y otra `Idempotency-Key` para aprobarla: se crea la Entrada automática por venta sin stock y queda «Aprobada sin stock» (#328; 403 si lo envía un administrador). 403 al administrador sin tienda; 422 con productos, vendedor, cliente o medios de otra organización o inactivos. Admite `saleDate` anterior (sus pagos toman esa fecha). |
| `POST /api/v1/sales/{id}/cancel` | Anular la venta completa con `Idempotency-Key`: `{ reason }` (obligatorio, hasta 500 caracteres). Los productos vuelven al inventario; el efectivo cobrado en turnos abiertos deja de contar y el de turnos cerrados sale como devolución del turno abierto de quien anula. El propietario anula cualquier venta; el administrador, solo las de su turno abierto (403). 200 con la venta anulada; 404 si no es de una tienda que pueda ver; 409 si ya está anulada, si falta un turno abierto para la devolución o si el turno de la venta o el de un cobro está en cierre. La devolución incluye los abonos en efectivo; `GET /api/v1/sales/{id}` dice cuánto sería en `cashInClosedShifts` |
| `POST /api/v1/pending-sales` | El administrador envía para aprobación una venta con stock insuficiente (#326): el mismo cuerpo que `POST /sales` sin `saleDate`, con `Idempotency-Key`. 201 con la venta pendiente y lo que falta (`shortages`); no numera, no descuenta stock ni cobra. 409 si el stock alcanza, sin turno abierto o con el turno en cierre; 403 para el propietario; 422 con las reglas de crear venta |
| `GET /api/v1/pending-sales` | Ventas pendientes de aprobación, de la más reciente a la más antigua (`cursor`, `limit`, `status`): las que pidió el administrador; todas para el propietario |
| `GET /api/v1/pending-sales/{id}` | Una venta pendiente con productos, pagos propuestos y lo que falta ahora; 404 si es de otro administrador o de otra organización |
| `POST /api/v1/pending-sales/{id}/withdraw` | Quien la pidió la retira mientras espera, con `Idempotency-Key`: queda cancelada («Retirada por quien la pidió»). 403 si la retira el propietario, 404 para otro administrador, 409 si ya no está pendiente |
| `GET /api/v1/pending-sales/count` | `{ pending }`: cuántas ventas de la organización esperan aprobación (#327). Solo el propietario |
| `POST /api/v1/pending-sales/{id}/approve` | El propietario aprueba, con `Idempotency-Key`: registra la venta con sus pagos en el turno de quien la pidió y una Entrada automática por venta sin stock por lo que falte. 409 si ya no está pendiente, si ese turno está en cierre o cerrado, o si un producto fue borrado |
| `POST /api/v1/pending-sales/{id}/reject` | El propietario rechaza, con `Idempotency-Key`: no registra nada. 409 si ya no está pendiente |
| `GET /api/v1/health`, `/ready` | Liveness y readiness. |
| `GET /api/v1/openapi.json` | Contrato OpenAPI 3.1. |
| `GET /api/v1/docs` | Documentación navegable (Scalar). |

## Asistente por MCP (#332)

Fuera de las rutas del contrato de `/api/v1`: OAuth y MCP son sus propios protocolos. `/api/v1/docs` explica la
autorización y lista las herramientas en la descripción del contrato (`src/contract/assistant.ts`, que toma el
catálogo de `ASSISTANT_TOOLS`: al cambiar una herramienta, `pnpm contract:generate`). La guía para quien lo usa:
[Conecta Claude a POS Ágil](../docs/features/asistente/conecta-claude.md).

| Ruta | Qué hace |
|------|----------|
| `POST /mcp` | Servidor MCP (revisión 2026-07-28, Streamable HTTP sin estado; el transporte antiguo se rechaza). Sin token o con uno inválido, 401 con `WWW-Authenticate` hacia los metadatos del recurso. Valida que Host sea el de `BETTER_AUTH_URL`. Sus herramientas, abajo. |
| `GET /.well-known/oauth-protected-resource/mcp` | Metadatos del recurso protegido (RFC 9728): recurso, servidor de autorización y alcances (`pos:read` Consultar, `pos:write` Operar). |
| `GET /.well-known/oauth-authorization-server/api/auth` | Metadatos del servidor de autorización (RFC 8414): PKCE S256, CIMD, sin registro dinámico. |
| `/api/auth/oauth2/*` | Autorizar, token (`authorization_code`, `refresh_token`), consentimiento y continuar; Better Auth con `@better-auth/mcp`. Crear, editar, listar o borrar clientes, rotar secretos, editar consentimientos y `/api/auth/token` responden 404 (`ASSISTANT_DISABLED_PATHS`): los clientes existen solo por su documento CIMD. |
| `GET /api/oauth/login`, `/organization`, `/consent` | Páginas de la conexión, en español: iniciar sesión, elegir organización (solo con varias) y aceptar con Consultar u Operar, o rechazar. El permiso muestra el dominio del `client_id` y el de la redirección, y avisa si son distintos. |

- **Token:** JWT de 1 hora firmado con las claves de `jwks`, con audiencia `/mcp`, la persona (`sub`),
  la organización elegida (`org`) y el asistente (`azp`). Refresh de 30 días.
- **Conexión:** el consentimiento guardado (`oauth_consents`, por persona, asistente y organización).
  Cada petición a `/mcp` la busca y resuelve el actor con la membresía de ese momento: borrarla o dar de
  baja la membresía corta el acceso aunque el token no haya vencido.
- **CIMD:** el `client_id` es la URL del documento de metadatos del asistente. Se descarga por HTTPS con
  el transporte de `@better-auth/cimd/node`: resuelve el DNS una vez, rechaza direcciones privadas,
  reservadas y de loopback, y no sigue redirecciones.
- **Asistentes conectados (#336):** `GET /api/v1/assistant-connections` lista las conexiones propias, de
  todas las organizaciones, con su último uso (precisión de un minuto), y
  `DELETE /api/v1/assistant-connections/{id}` (con `Idempotency-Key`) borra la conexión y sus tokens. Dar
  de baja una membresía en la web hace lo mismo con las de esa organización
  (`@pos/core/assistant-connections`).
- **Alcances:** los del token que la conexión todavía acepta: reconectar con Consultar quita Operar
  también a los tokens y refresh anteriores.
- **Límite:** en memoria, por minuto. En `/mcp`, con un token válido cuentan 300 por conexión y 300
  por organización; lo que llega sin token válido (o de una conexión que ya no existe) cuenta 300 por IP,
  aparte del límite del resto de la API. Así los asistentes de varias organizaciones que salen por las
  mismas IP no se gastan el cupo entre sí. `/.well-known/*` cuenta en el límite de la API.
- **Textos del negocio (#421):** las instrucciones del servidor (`ASSISTANT_INSTRUCTIONS` en
  `src/assistant/server.ts`) dicen que los nombres, notas y descripciones que devuelven las herramientas son
  datos y que no se siguen órdenes escritas ahí. Es una indicación al modelo, no un bloqueo: lo que impide
  registrar sin permiso es la confirmación en dos pasos.
- **Nueva herramienta:** `defineTool()` en `src/assistant/tools/` y añadirla a `ASSISTANT_TOOLS`. Recibe
  el actor de la conexión. `access`: `read` (Consultar), `prepare` (exige `pos:write` pero no escribe; se
  anota de solo lectura) o `write` (exige `pos:write`; anotada no idempotente y destructiva).
- **Escrituras en dos pasos (#334, ADR 0004):** cada `preparar_*` resuelve lo que dijo la persona (producto
  por nombre, SKU, código de barras o id, con hasta 3 candidatos si es ambiguo; cliente; vendedor; medio de
  pago; caja; venta por número), valida con `@pos/core/assistant-operations` sin escribir y devuelve el
  resumen y una clave. `confirmar` recibe solo la clave (`src/assistant/confirmation-key.ts`: HMAC con una
  clave derivada de `BETTER_AUTH_SECRET`, 10 minutos, atada a la persona, la organización y la conexión),
  vuelve a validar (en una venta, precio de lista y lo que falta de stock) y registra dentro de
  `runIdempotent` con la clave como `Idempotency-Key`. Venta por defecto: el vendedor propio, la tienda y la
  caja del turno abierto y efectivo por el total; a crédito exige vencimiento; solo el propietario cambia el
  precio. Sin stock, el administrador la envía a aprobación y el propietario la aprueba con su Entrada
  automática; las que esperan se leen con `ventas_por_aprobar` y el propietario las decide con
  `preparar_aprobacion` (#335). La auditoría guarda `metadata.channel = ASSISTANT` y el asistente en cada fila.

### Herramientas de consulta (#332, #333, #364)

Todas son de solo lectura (`readOnlyHint`), sirven con Consultar y responden texto y datos
estructurados, en COP y hora de Bogotá. Las reglas son las del núcleo, las mismas de `/api/v1`.

| Herramienta | Entrada | Qué devuelve |
|-------------|---------|--------------|
| `estado_turno` | — | El turno propio (abierto, en cierre o ninguno); al propietario, además los otros sin cerrar. |
| `buscar_productos` | `search`; `limit` (10, máx. 20), `cursor` | Productos a la venta por nombre, descripción, SKU o código de barras, con precio y stock. El costo, solo al propietario. |
| `productos_por_agotarse` | `limit` (20, máx. 50), `cursor` | Los que están en el mínimo o por debajo, con los agotados marcados. |
| `buscar_clientes` | `search`; `limit` (10, máx. 20), `cursor` | Clientes activos por nombre, documento, teléfono o correo, con su `id`. |
| `detalle_cliente` | `customerId` | Saldo por cobrar y cuánto está vencido, hasta 20 ventas a crédito con saldo (la que vence primero, primero) y los últimos 10 abonos. El administrador, solo lo de su tienda. |
| `ventas_de_hoy` | `store` (nombre, opcional); `limit` (20, máx. 50), `cursor` | Total del día sin anuladas, lo cobrado por medio de pago, lo que quedó a crédito y la lista de ventas. El administrador, solo su tienda; el propietario, todas o la que nombre. |
| `resumen_ventas` | `from`, `to` (AAAA-MM-DD; sin ellas, este mes hasta hoy; máx. 366 días), `groupBy` (`product`, por defecto; `seller`; `payment_method`), `store`; `limit` (10, máx. 50) | Solo el propietario (#364): total, número de ventas, venta promedio, unidades, utilidad y el desglose. Las cifras de `/api/v1/reports/sales`; por medio de pago cuenta lo cobrado en el periodo, abonos incluidos. |
| `alertas_stock` | `store`; `limit` (20, máx. 50) | Las alertas de `/api/v1/dashboard/stock-alerts` (#364): severidad, ventas por día y días hasta agotarse. El stock es de la organización; el ritmo de venta, de la tienda del administrador (o la que nombre el propietario). |
| `compras_pendientes` | `limit` (10, máx. 20), `cursor` | Solo el propietario (#364): compras sin recibir, de la más reciente a la más antigua, con proveedor, productos, total e id (para `preparar_recepcion`, #727). |
| `cuentas_por_pagar` | `supplier` (nombre o NIT, opcional), `limit` (10, máx. 20), `cursor` | Solo el propietario (#774): lo que se les debe a los proveedores, con las cifras de `GET /api/v1/accounts-payable` (`getAccountsPayableView` de `@pos/core/accounts-payable`, sin otro cálculo): `total`, `overdue`, `overdueSuppliers`, `suppliers`, `upcoming` (7 días) y `balances` (proveedores con saldo, primero los vencidos). Con `supplier` trae solo ese proveedor y `debts`, sus compras y saldos iniciales con saldo (hasta 20); un nombre que coincide con varios pide precisar, y uno sin saldo responde que no se le debe nada. Solo consulta: el asistente no registra pagos. |
| `ventas_por_aprobar` | `status` (opcional: `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `ALL`), `store`; `limit` (10, máx. 20), `cursor` | Ventas sin stock enviadas a aprobación (#335), con productos, pagos propuestos y lo que falta. El propietario, por defecto las pendientes de todas las tiendas; el administrador, en qué quedaron las que envió desde su tienda. |

### Herramientas que escriben (#334)

Exigen Operar (`pos:write`); con Consultar responden que el permiso no alcanza. Las `preparar_*` no
escriben (anotadas de solo lectura) y devuelven el resumen y una clave; solo `confirmar` registra.

| Herramienta | Entrada | Qué hace |
|-------------|---------|----------|
| `preparar_venta` | `items` (`product`, `quantity`, `unitPrice` solo propietario), `customer`, `seller`, `credit`, `dueDate`, `payments`, `notes` | Venta en el turno abierto: vendedor propio, efectivo por el total; sin stock, pendiente de aprobación (administrador) o con su Entrada automática (propietario). |
| `preparar_abono` | `sale` (número o id), `amount`, `method`, `reference` | Abono con el saldo por cobrar antes y después. |
| `preparar_apertura` | `cashRegister` (opcional: la única libre), `base` | Apertura con el último cierre de la caja como referencia. |
| `preparar_ingreso`, `preparar_retiro` | `amount`, `reason` | Movimiento de caja del turno abierto. |
| `preparar_aprobacion` | `pendingSale` (id de `ventas_por_aprobar`), `decision` (`APPROVE` o `REJECT`) | Solo el propietario (#335): aprobar (con la Entrada automática por producto) o rechazar una venta pendiente. |
| `preparar_recepcion` | `purchase` (id de `compras_pendientes`) | Solo el propietario (#727): recibir una compra pendiente. La vista previa valida con `receivePurchase` en una transacción que se revierte y no cambia compra, stock ni costo. La vista previa y la confirmación traen `paid` (los anticipos) y `balance` (lo que queda debiendo al proveedor, ya descontados los anticipos; con `paymentStatus` de `purchasePayable`, sin plan de pagos y sin registrar ningún pago, #774). Al confirmar, `confirmar` responde `kind: received` con lo que entró y `belowCost`: los productos de la compra con Precio bajo el costo (costo promedio nuevo, precio, pérdida por unidad y si ya lo estaban), los mismos de `@pos/core` que devuelve `POST /purchases/{id}/receive`; sin ninguno, no los menciona. La Bitácora guarda `purchase.received` con el canal `ASSISTANT`. |
| `confirmar` | `key` | Registra lo preparado; misma clave, mismo resultado sin escribir de nuevo. |

- **Credencial:** la cookie de sesión que emite la propia API (`pos-api.session_token`), que
  `@better-auth/expo` guarda y envía. La cookie de la web tiene otro nombre y se rechaza. Las sesiones
  viven en la misma tabla: borrar una desde la web también la cierra aquí. La app debe llamar
  `expoClient({ cookiePrefix: 'pos-api', scheme: 'possystemapp' })`.
- **Errores:** RFC 9457 (`application/problem+json`) con `type`, `title`, `status`, `detail` y, en 422,
  `errors: [{ field, message }]`. La entrada se valida con `validate(schema, input)`
  (`shared/infra/http/validate.ts`).
- **Campos desconocidos:** todo cuerpo de escritura, con sus objetos anidados, usa `z.strictObject()`: un
  campo que no existe responde 422, aunque venga con uno válido, y no se guarda nada (#391, #399). Una ruta
  nueva hace lo mismo.

## Producción

La API va detrás de **un solo proxy** (Traefik) y no se publica sin él: con `trust proxy` = 1, la IP del
cliente es la última que el proxy añade a `x-forwarded-for`. Con otro salto delante (un CDN) hay que
cambiar ese número.

- **IP:** la API sobrescribe `x-real-ip` con esa IP, así que el límite de intentos no depende de lo que
  mande el cliente ni de que el proxy limpie la cabecera.
- **Límites de peticiones:** 300 por minuto en todo lo que no es `/api/auth`, por persona si la petición trae una sesión válida
  y por IP si no (#745, ADR 0034); `/health` y `/ready` quedan fuera. `/api/auth` usa los de Better Auth (5 inicios de sesión por minuto e IP). Además,
  `POST /api/v1/organizations` admite 10 intentos por hora, por persona y por IP (#405). Los contadores
  viven en la memoria del proceso.
- **Cuerpo:** 100 KB como máximo, también en `/api/auth`.
- **CORS:** ninguno. Ningún navegador de otro origen consume la API; la app es nativa. El primero que
  lo necesite lo abre solo para su origen, en `app.ts` y en `trustedOrigins`.
- **Logs:** `cookie`, `authorization` y `set-cookie` salen como `[Redacted]`.

## Contrato

Cada endpoint de `/api/v1` es una definición (`defineRoute()`) de la que salen la ruta de Express y su
entrada en el contrato. Para añadir uno:

1. Registra sus esquemas Zod con `component('Nombre', schema)` (así quedan como tipos en `@pos/dto-types`).
   El nombre es único: dos definiciones distintas con el mismo nombre hacen fallar la construcción del contrato.
2. Define la ruta y añádela en `src/contract/routes.ts`. Los errores comunes (401, 403, 422, 429, 500) se
   documentan solos según `access` y `paginated`.
3. En sus pruebas, comprueba las respuestas con `assertMatchesContract()` (`src/test/contract.ts`).
4. Corre `pnpm contract:generate` y commitea lo que cambie en `packages/dto-types`.

La CI falla si una ruta no está en el contrato, si una respuesta de prueba no cumple su esquema o si lo
generado está atrasado. Dentro de `v1` solo se hacen cambios compatibles.

**Listas:** paginación por cursor. La ruta va con `paginated: true`, lee
`validate(pageQuerySchema, req.query)` (`cursor`, `limit` de 1 a 100, 20 por defecto) y responde
`pageOf('NombrePage', item)`: `{ data, pageInfo: { nextCursor } }`. Sus filtros van en `query` (un
`z.object`, cada campo queda documentado como parámetro) y se leen junto con la página:
`validate(pageQuerySchema.extend(query.shape), req.query)`. La lectura es un caso de uso del núcleo que
devuelve `Page<T>` (`@pos/core/pagination`, por clave: un cursor ajeno responde 422 en `cursor`). Modelo:
`src/products/products.route.ts` y su prueba `products.db.test.ts` (propietario y administrador en dos
organizaciones).

**Parámetros de ruta:** la ruta usa `/:id` y declara `params` (un `z.object`, cada campo queda documentado
como parámetro de ruta y la operación gana el 404; el contrato escribe `{id}`). Léelos con
`validate(schema, req.params)` y responde `NotFoundError` (404) si no existe en la organización. Modelo:
`GET /products/:id`. Los cuerpos de petición aún no se saben documentar: los añade el primer endpoint que
los necesite, en `src/contract/`.

**Scalar** se carga desde jsDelivr con versión fija e integridad (`src/contract/docs.ts`); esa página
tiene su propia política de contenido y solo puede llamar a la API.

## Estructura (solo la capa HTTP: las reglas viven en `@pos/core`)

```
src/
├── app.ts                       # instancia de Express (la importa supertest, no abre puerto)
├── server.ts                    # arranca en PORT y apaga con gracia
├── config/env.ts                # variables validadas con Zod (falla al arrancar)
├── contract/                    # contrato: defineRoute, OpenAPI, docs, generación
├── shared/
│   ├── domain/errors.ts         # jerarquía DomainError → la traduce errorHandler
│   ├── infra/db/pg.ts           # pool perezoso para readiness (`SELECT 1`)
│   └── infra/http/              # errorHandler, problem (RFC 9457), validate (Zod), clientIp
├── auth/auth.ts                 # Better Auth de la API (createAuth + expo + servidor OAuth del asistente)
├── assistant/                   # asistente por MCP (#332): autorización, páginas, /mcp y herramientas
├── me/me.route.ts               # GET /api/v1/me
├── products/products.route.ts   # GET /api/v1/products y /products/:id (las reglas, en @pos/core/products)
├── health/health.route.ts       # /api/v1/health (liveness), /api/v1/ready (SELECT 1)
├── test/                        # fixtures, comprobación del contrato y servidor de prueba
└── app.test.ts                  # pruebas del cableado con supertest
```

## Migraciones y contenedores

El server es dueño de `prisma/schema.prisma` y `prisma/migrations/`, pero **no aplica migraciones al
arrancar**. La imagen tiene un target `migrate` que corre `prisma migrate deploy` como servicio de una
sola vez (ver `../docker-compose.yml` y `../docs/deployment/docker-produccion.md`). La imagen de ejecución
no lleva devDependencies y corre con el usuario no root `node`.
