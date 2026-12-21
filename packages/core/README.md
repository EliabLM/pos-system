# @pos/core

Núcleo compartido por las entradas de POS Ágil (ADR 0002): las server actions de
la web y la API de Express (`pos-system-server`, desde #242). No depende de Next ni de Express.

## Capas (`src/`)

| Carpeta | Qué hay |
|---------|---------|
| `domain/` | Actor y `ActorError`, `RuleError` (una regla de negocio dice que no; cada entrada la traduce), reglas de correo y contraseña, mensajes de autenticación, paginación por cursor (`pagination.ts`) y el día de negocio de Colombia, del día a `Date` y de `Date` al día (`business-day.ts`). |
| `application/` | Resolución del actor (sobre puertos) y la organización de la petición (`tenant-context`). |
| `adapters/prisma/` | `createPrismaClient()`, `prisma` y `systemDb` con aislamiento por organización (#26), la auditoría (#27; desde #599 la Bitácora: cada código con su acción y su tema, `auditChange` que guarda solo lo que cambió y no escribe nada sin cambios, ADR 0065), su consulta (`audit-queries.ts`, solo del propietario, con las descripciones en español de `audit-descriptions.ts`, #358; desde #602 los filtros por tema y canal y `getAuditLog`, el detalle con el antes y el después legibles de `audit-values.ts` y el enlace al registro afectado), las consultas que comparten los reportes y el dashboard (`report-queries.ts`) y los reportes del propietario: los 5 de ventas (`sales-reports.ts`, #359), los 3 financieros (`financial-reports.ts`) y los 4 de inventario (`inventory-reports.ts`, #360), los 6 de clientes (`customer-reports.ts`, #361), el dashboard, de cualquier miembro y del administrador solo con su tienda (`dashboard.ts`, #362), el vendedor propio (#75), el perfil del actor y las lecturas del catálogo (`products.ts`, #291; con `findBelowCostProducts`, los productos con Precio bajo el costo, solo del propietario, sobre la regla de `domain/below-cost.ts`, #657) de los catálogos de venta, categorías, marcas y unidades de medida (`catalogs.ts`, #295, #293, #348) y sus escrituras, solo del propietario (`catalog-writes.ts`, #348), y de los clientes (`customers.ts`, #294), los turnos (`shifts.ts`, #305, y su cierre ciego y cierre forzado, `shift-close.ts`, #307 y #308), su efectivo (`shift-cash.ts`) y sus ingresos y retiros (`shift-movements.ts`, #306), su historial y reporte de cierre (`shift-history.ts`, #309), crear venta (`sales.ts`, #325) con su lote de stock (`stock.ts`), la lista y el detalle de ventas (`sale-queries.ts`, #322), los abonos (`sale-payments.ts`, con la regla de tienda en `domain/sale-access.ts`) el saldo por cobrar de un cliente (`customer-balance.ts`, #323), las cifras y el historial de compras de clientes y proveedores (`customer-purchases.ts` y `supplier-purchases.ts`, #646), anular (`sale-cancel.ts`, #324), la venta pendiente de aprobación (`pending-sales.ts`, #326), el estado del turno para el asistente (`shift-status.ts`, #332), lo vendido en un periodo con sus medios de pago (`sales-day.ts`, #333), las escrituras del asistente en dos pasos (`assistant-operations.ts`, #334, ADR 0004: `prepare*` valida sin escribir y `confirmAssistantOperation` registra; con #335, también la aprobación o el rechazo de una venta pendiente) las escrituras de productos (`product-writes.ts`, #350: SKU y código de barras únicos, imagen y referencias de la organización y auditoría del cambio de precio) y la idempotencia de las escrituras (`idempotency.ts`, ADR 0003). La administración de tiendas (con su «Caja principal»), cajas, proveedores y configuración del negocio está en `stores.ts`, `cash-registers.ts`, `suppliers.ts` y `business-config.ts` (#349). El alta de una organización (`organizations.ts`, #357): en una sola transacción, la organización, la membresía de propietario, su vendedor, el giro y los catálogos iniciales del giro (`domain/initial-catalog.ts`) con los casos de uso de catálogo; el NIT es único (`domain/nit.ts`). Usuarios y membresías (`users.ts`, #355): listar, editar, cambiar la contraseña (cierra las sesiones), dar de baja (vendedor, sesiones y asistentes en una transacción) y restaurar, solo del propietario y sin tocar la identidad de quien está en otra organización. Las invitaciones de administradores (`invitations.ts`, #356): invitar con la tienda obligatoria (reinvitar deja vigente solo la última), listar las pendientes y cancelar, sobre la instancia de Better Auth que pasa cada entrada. Los movimientos de stock hechos a mano (Entrada, Salida y Ajuste, por lotes, con auditoría; borrar solo el último de un producto; la lista por cursor) están en `stock-movements.ts` (#352). Las compras a proveedores (`purchases.ts`, #353): crear con su número bajo candado consultivo y el total calculado, recibir solo pendientes (una Entrada por producto con `recordStockLines` de `stock.ts`, sin cambiar el costo) y cancelar solo pendientes, con la lista por cursor de la API y la paginada de la web. Los gastos del negocio (`expenses.ts`, #579, ADR 0063): registrar, editar y borrar (lógico, #574) solo del propietario, sin caja ni turno y con auditoría, la lista por cursor con el total de lo filtrado y las categorías de gasto (su alta, renombre, desactivación y borrado en `expense-categories.ts`, #576, que bloquea la categoría al registrar un gasto); la lista inicial de categorías está en `domain/initial-catalog.ts`. |
| `adapters/images/` | Imágenes de producto (#347, ADR 0005): el puerto `ImageStorage` con sus adaptadores (OCI Object Storage por S3, memoria para las pruebas, disco del volumen de antes y bucket con el volumen de respaldo), la configuración por `S3_*`, el procesado con `sharp`, la subida (`readUploadedImage`, `uploadProductImage`: solo el propietario) el tope de subidas por hora (`quota.ts`), la copia del volumen al bucket y el barrido de las imágenes sin producto (#384). Las claves están en `domain/image-keys.ts`. Se importa de `@pos/core/images`. |
| `src/scripts/` | Scripts de Ops (van en la imagen de la API): `copy-images-to-bucket.ts` copia el volumen al bucket y `sweep-orphan-images.ts` borra las imágenes sin producto (#384). |
| `adapters/auth/` | Configuración de Better Auth (`createAuth()`) y el actor sobre Better Auth y la base. Para el asistente (#332): `getConnectionActor()` resuelve el actor de un token (persona y organización, con su membresía de ese momento), `assistant.ts` las organizaciones que se pueden conectar y la conexión guardada, `assistant-connections.ts` los "Asistentes conectados" (#336: listar, desconectar, revocar al dar de baja y registrar el último uso), y `json-lists.ts` adapta a Prisma las listas `jsonb` del servidor OAuth. |
| `generated/prisma/` | Cliente generado desde `pos-system-server/prisma/schema.prisma`. Va en git. |

Lo público es lo que declara `exports` en `package.json`.

## Cómo lo usa una entrada

```ts
const auth = createAuth({ channel, plugins }); // @pos/core/auth; channel: 'WEB' | 'APP'
const actors = createActorResolver(auth);     // @pos/core/actor
const actor = await actors.requireActor(headers, { roles: ['OWNER'] });
```

- `headers` son las de la petición. Pásalas **sin un `await` antes** (acepta una
  promesa): la organización solo llega a las consultas del llamador si el núcleo
  la abre antes del primer `await`.
- `createAuth()` recibe solo lo que cambia entre entradas: su `channel` (lo que la
  auditoría guarda de sus acciones, #358), sus `plugins` (la web:
  `nextCookies`; la API: `expo`), el `cookiePrefix` y los `trustedOrigins`. Las
  reglas del login y de las invitaciones (auditoría y vendedor propio incluidos)
  son las mismas en las dos.

## Casos de uso de lectura

Una lectura que comparten la web y la API vive aquí con sus reglas (organización, lo que
ve cada rol, búsqueda). Recibe el cliente de Prisma de la entrada y el actor:

```ts
const actor = await actors.requireActor(headers);
const page = await listProducts(prisma, actor, { search, status }, { cursor, limit }); // la API
const all = await findProducts(prisma, actor, filters, { includeDeleted });           // la web
```

Las listas de la API devuelven `Page<T>` con `toPage()` de `@pos/core/pagination`: piden
`limit + 1` filas ordenadas por una clave única (`[name, id]` en productos) y el cursor es esa
clave codificada. Sus pruebas son las de la API (`pos-system-server`, `*.db.test.ts`).

## Comandos

```bash
pnpm --filter @pos/core db:generate   # cliente de Prisma
pnpm --filter @pos/core build         # tsc → dist/ (lo que importan las entradas)
pnpm --filter @pos/core lint
```

`pnpm --filter @pos/core exec prisma db seed` carga los datos de demostración (el
seed es de la web; Prisma 7 ya no lo corre solo en `migrate reset`).

`pnpm install` ya genera y compila. Después de editar el núcleo hay que
compilarlo: las entradas importan `dist/`. Sus pruebas son las de las entradas
(`pos-system-client` y `pos-system-server`).
