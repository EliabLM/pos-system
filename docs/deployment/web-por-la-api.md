# La web entra por la API: reenvío y una sola sesión (#669)

Primer paso del spec 7 (#666, [ADR 0068](../adr/0068-la-web-entra-por-la-api-con-reenvio-y-una-sola-sesion.md)). Desde aquí la web inicia y cierra sesión con la Better Auth de la API: su servidor Next reenvía `/api/*` a la API por la red interna y el navegador solo habla con `pos.posagil.com`.

## Qué cambia

- **El reenvío.** `pos-system-client/src/app/api/[...path]/route.ts` manda a la API todo lo que llega a `/api/*` y la web no atiende ella misma (`/api/health` y `/api/ready` siguen siendo de la web). Los enlaces de fotos guardados como `/api/images/<clave>` se reenvían a `/api/v1/images/<clave>` (#670). Pasa método, ruta, consulta, cuerpo, cookie y origen; devuelve estado, cuerpo y todas las cookies, sin seguir redirecciones. Si la API no responde, contesta 502 en formato RFC 9457.
- **La IP real.** El reenvío manda en `X-Forwarded-For` solo el último salto de la petición que recibió (el que agregó Traefik) y descarta lo demás que mande el cliente. La API confía en un solo salto (`trust proxy` = 1): ve la IP de la persona, no la del contenedor de la web, en el límite de intentos y en la Bitácora.
- **Una sola Better Auth.** La web ya no tiene la suya (ni su handler ni sus variables `BETTER_AUTH_*`). La cookie es la de la API, `__Secure-pos-api.session_token`, y queda en el dominio de la web porque la API responde a través del reenvío. Los layouts de la web preguntan a la API a dónde entra la persona (`/api/v1/me/access`, #680).
- **El canal en la sesión.** Al iniciar sesión, la API guarda en `sessions.channel` si es `WEB` (la petición viene del origen `WEB_URL`) o `APP` (cualquier otro, como el esquema de la app). El vendedor propio, la Bitácora de inicio y cierre de sesión, la invitación aceptada y cada acción toman el canal de ahí. Ninguna cabecera de una petición lo cambia. Un intento fallido no tiene sesión: toma el canal del origen de esa petición.
- **Orígenes de confianza.** La API acepta `WEB_URL` como origen de confianza de Better Auth, además del suyo y del esquema de la app.
- **`get-session` sin límite por IP.** La web la pide en cada action; con el límite general (100 por minuto e IP) varias personas detrás de una misma IP se quedarían sin sesión. Leer la sesión no sirve para adivinar credenciales: el inicio de sesión mantiene su límite.

## Variables

**client**

| Variable | Valor |
|----------|-------|
| `API_INTERNAL_URL` | **Nueva, obligatoria.** Dirección de la API dentro de la red de Docker/Coolify, por ejemplo `http://<servicio-de-la-api>:3001`. Nunca la URL pública. Sin ella, el reenvío responde 503 y nadie puede iniciar sesión |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `HTTPS_ENABLED` | Ya no se usan en la web: se pueden quitar del recurso |
| `NEXT_PUBLIC_API_URL` | Sin uso: se puede quitar |

**server**

| Variable | Valor |
|----------|-------|
| `WEB_URL` | Ya existe: `https://pos.posagil.com`. Ahora además decide el canal Web y es origen de confianza. Si cambia el dominio de la web, se cambia aquí |
| `BETTER_AUTH_SECRET` | Sigue igual. Ya no tiene que coincidir con el de la web |

## Despliegue (Ops)

1. **Migrador** (`20261221120000_session_channel`): agrega `sessions.channel` con valor `APP` por defecto. No borra filas ni columnas.
2. **API** con la imagen del mismo commit. Antes de seguir: `/api/v1/ready` en 200.
3. **Web**, con `API_INTERNAL_URL` ya definida en su recurso. Comprobar que `https://pos.posagil.com/api/v1/me` responde 401 en formato RFC 9457 sin sesión (lo contesta la API a través del reenvío).
4. **Todos inician sesión una vez.** Las sesiones que la web abrió con su Better Auth dejan de valer: la web ahora busca la cookie de la API. Avisar a los negocios antes de desplegar. Las sesiones de la app siguen vivas.
5. Comprobar en la Bitácora que un inicio de sesión en la web sale con canal Web y la IP de quien entró, no la del contenedor de la web, y que el log de la API no muestra «Rate limiting could not determine a client IP».

Vuelta atrás: volver a la imagen anterior de la web y de la API. La columna `channel` puede quedarse; la versión anterior no la lee. Todos tendrían que iniciar sesión otra vez.

## Compras, inventario y gastos (#673)

Segundo módulo de la web que pasa a la API. Los hooks `usePurchases`, `useStockMovement` y `useExpenses` llaman a `/api/v1/purchases`, `/stock-movements`, `/expenses` y `/expense-categories` con `@pos/api-client`; las server actions de esos tres módulos y sus pruebas de base y de acceso se borraron. Crear y recibir una compra, registrar una Entrada, Salida o Ajuste y registrar un gasto mandan su `Idempotency-Key`.

- **La API ganó lo que la web usaba:** `GET /stock-movements?page=` salta a una página por su número (la tabla de la web tiene primera y última página), el movimiento trae el SKU, la imagen y el correo de quien lo registró, y la compra trae los datos de contacto del proveedor y `updatedAt`. Cambios aditivos al contrato.
- **Despliegue (Ops):** API primero, luego la web. No hay migración ni variables nuevas. Una web nueva con la API anterior no muestra la lista de movimientos paginada ni el detalle de una compra completo.

## Clientes y proveedores (#675)

Tercer módulo de la web que pasa a la API. Los hooks `useCustomers` y `useSuppliers` llaman a `/api/v1/customers` y `/api/v1/suppliers` (con sus `/statistics` y `/purchases`) con `@pos/api-client`; se borraron las server actions `customer` y `supplier` con sus pruebas de acceso. Crear un cliente manda su `Idempotency-Key`; editar, desactivar, reactivar y eliminar no la llevan (ADR 0003).

- **La API ganó lo que la web usaba:** los filtros `city` y `department` en `GET /customers` y `GET /suppliers`, y en cada cliente de la lista y del detalle, `address`, `city`, `department`, `createdAt` y `updatedAt`. Cambios aditivos al contrato.
- **Despliegue (Ops):** API primero, luego la web. No hay migración ni variables nuevas. Una web nueva con la API anterior no filtra por ciudad ni departamento y no muestra las fechas de un cliente.

## Equipo, invitaciones y alta del negocio (#676)

Los hooks `useUsers`, `useSellers`, `useInvitations` y `useOrganizations` llaman a `/api/v1/users`, `/sellers`, `/invitations` y `/organizations` con `@pos/api-client` (`src/lib/api/team.ts` mapea la persona de la API a lo que ya pintaban las pantallas); conservan sus `queryKey` e invalidaciones. Se borraron las server actions `user`, `seller`, `invitation` y `organization` con sus pruebas de base y de acceso. Editar a una persona con contraseña son dos llamadas: `PATCH /users/{id}` y `POST /users/{id}/password`.

- **La página de invitación** (`/invitacion/{id}`) ya no lee la base ni la sesión en el servidor de Next: pide `GET /invitations/{id}/preview` (pública, el `id` secreto es la credencial) y la sesión con el cliente de Better Auth.
- **El alta del negocio** toma el canal de la sesión (Web o App) en `POST /organizations`; antes la API la registraba siempre como App. La Bitácora de `organization.created` sale como «Web» si se creó desde la web.
- **La API ganó:** `GET /sellers/me`, `GET /invitations/{id}/preview` y, en cada persona de `/users`, `updatedAt` y `passwordChangedAt`. Cambios aditivos al contrato.
- **Despliegue (Ops):** API primero, luego la web. No hay migración ni variables nuevas. Una web nueva con la API anterior no abre las invitaciones ni muestra el vendedor propio en la venta rápida.

## Cierre: la web sin base de datos (#680)

Último ticket del spec #666 ([ADR 0002](../adr/0002-nucleo-unico-con-dos-entradas.md) cumplido). La web ya no tiene acceso a la base ni al almacenamiento:

- **Fuera de la web:** las server actions (`src/actions` ya no existe), `getActor()` y su lectura de la base, el almacenamiento de imágenes (`src/lib/storage`), las pruebas de base de la web (`pnpm test:db`) y las dependencias `@prisma/client` y `prisma` (`bcrypt` quedó solo para la semilla y las pruebas). `src/app/api/ready` ya no hace `SELECT 1`: pregunta a la API si está lista.
- **Layouts y página de inicio:** piden `GET /api/v1/me/access` a la API con la cookie y la IP reenviadas. Responde el rol, `onboarding` (sin negocio) o `blocked` con su motivo (organización desactivada o membresía suspendida). Un 401 manda a iniciar sesión; **un 429 no**: la web muestra «Hay muchas solicitudes» y reintenta (en el servidor refresca la pantalla a los 5 s; en el navegador reintenta `/me` a los 3, 5, 10, 15 y 20 s).
- **Límite de la API:** el general sube a 1000 peticiones por minuto por persona con sesión; sin sesión sigue en 300 por IP, y el inicio de sesión y el registro conservan los suyos ([ADR 0034](../adr/0034-cada-entrada-de-la-api-tiene-su-limite.md)).
- **La guardia** (`test/actions-guard.test.mjs`, [ADR 0057](../adr/0057-las-pruebas-guardian-leen-el-codigo-de-la-web.md)) falla si en la web aparece un `'use server'`, un import de Prisma de servidor o una de las variables de la base y del almacenamiento.
- **La imagen** de la web no genera Prisma: instala con `--ignore-scripts`, compila el núcleo con `tsc` sobre el cliente que ya está en el repo y no copia `pos-system-server/prisma/`.

### Despliegue (Ops): API primero, luego la web

1. **API** con la imagen del mismo commit (trae `/me/access` y el límite de 1000). Esperar `/api/v1/ready` en 200. Sin migración.
2. **Web** con la imagen del mismo commit. En el recurso `pos-client` quedan solo `API_INTERNAL_URL`, `PORT` y `HOSTNAME`: **quitar** `DATABASE_URL`, `DIRECT_URL`, `S3_*`, `UPLOADS_DIR`, `MAX_IMAGE_UPLOAD_MB` y, si siguen, `BETTER_AUTH_*`, `HTTPS_ENABLED` y `NEXT_PUBLIC_API_URL`. El contenedor arranca sin ellas; su readiness (`/api/ready`) responde 200 solo si la API está lista, así que con la API abajo Coolify lo retira del tráfico.
3. Comprobar: `https://pos.posagil.com/api/ready` en 200, iniciar sesión, abrir el Panel y ver una foto de producto (viejas y nuevas: las viejas dependen de que la copia al bucket ya esté hecha, [`imagenes-producto.md`](./imagenes-producto.md)).
4. Dejar de montar `pos-uploads` en `pos-client` si lo permite el recurso. **No borrar el volumen**: queda en «Pendiente de tu mano» para el sí de Eliab.

Vuelta atrás: imagen anterior de la web y de la API. La web anterior necesita sus variables de la base, que hay que volver a ponerle.
