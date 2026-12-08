# Plan para separar la lógica y abrir una API

> **RECHAZADO el 8-dic-2026.** No implementar. En su lugar rigen el
> [ADR 0002](../adr/0002-nucleo-unico-con-dos-entradas.md) y
> [`migracion-3-proyectos.md`](./migracion-3-proyectos.md). El texto queda como
> registro de la propuesta y de la foto del código al 7-dic-2026.

> **Objetivo:** decidir cómo y cuándo POS Ágil expone una API, partiendo de lo
> que hay hoy en `main` (commit `6ce3a01`).
>
> **Fecha:** 2026-12-07 · **Estado:** Rechazado (2026-12-08) · **Issue:** #29
>
> Proponía sustituir las Fases 2 a 5 de [`migracion-3-proyectos.md`](./migracion-3-proyectos.md).

Marcas usadas: **[PROPUESTA]** recomendación sin aprobar · **[DECIDE ELIAB]**
decisión pendiente · **[NO VERIFICADO]** dato que no se comprobó.

## Resumen

**[PROPUESTA]** No mover la lógica a Express todavía. Cuando haya un consumidor
que no sea la web, exponer `/api/v1` con route handlers del mismo Next, sobre las
mismas funciones que usan las server actions. La web no cambia, no se duplican
reglas y no se suma un proceso al VPS. Express queda para cuando haya un motivo
concreto (sección 4).

Mientras no exista ese consumidor, solo vale la pena la limpieza de la Fase 0.

## 1. Decisiones pendientes

| # | **[DECIDE ELIAB]** | **[PROPUESTA]** | Alternativa y su costo |
|---|--------------------|-----------------|------------------------|
| E1 | Dónde vive la API | Route handlers en el client | Express ahora: hay que sacar Prisma, sesión, aislamiento y reglas a un paquete compartido antes del primer endpoint, y operar dos servicios |
| E2 | Qué pasa con la web | Sigue con server actions | Que consuma la API (plan anterior): reescribir hooks y unas 170 funciones sin cambio visible para el usuario |
| E3 | Qué dispara el trabajo | Un consumidor externo aprobado y con spec (app móvil u otra integración) | Hacer la API antes: se diseña sin saber quién la usa |
| E4 | `pos-system-app` (D7) | Sacarla del workspace y no tocarla | Congelarla dentro: sus dependencias siguen en el lockfile raíz |
| E5 | Lockfiles (D5) | Unificar después de E4, como tarea aparte | Seguir con dos: dos instalaciones en CI y dos revisiones de dependencias |
| E6 | Recurso `pos-server` en producción | Dejar de desplegarlo: solo responde health | Mantenerlo: gasta memoria y un paso de despliegue sin dar nada |

E1 y E2 cambian la decisión D2 del plan anterior (extraer módulo por módulo y
borrar las server actions).

## 2. Estado tras los issues #9 a #28

Cerrados todos menos #22 (feature flags, en backlog: no se usan hasta tener
clientes pagos).

| Área | Hoy en `main` |
|------|---------------|
| Lógica de negocio | Toda en `pos-system-client/src/actions/`: 25 carpetas y unas 170 funciones exportadas |
| Identidad y permisos | `getActor()` / `requireActor()` en todas las actions y route handlers, con pruebas guardianas |
| Autenticación | Better Auth 1.7.29 (correo y contraseña, plugin `organization`), sesiones en BD, cookie. No hay token ni API key para clientes sin navegador |
| Aislamiento (#26) | RLS con rol `pos_app` y `app.tenant_id` por consulta. En producción depende de los pasos de [`aislamiento-bd.md`](../deployment/aislamiento-bd.md) **[NO VERIFICADO]** que estén aplicados |
| Datos | 28 modelos y 33 migraciones; el schema es del server y el cliente generado vive en el client |
| Herramientas | Node 26, pnpm 10.7.1, Prisma 6.19.3 (sin soporte oficial de Node 26, #139) |
| `pos-system-server` | Express 5 con `/api/v1/health` y `/api/v1/ready`. Sin dominio |
| `packages/*` | `dto-types` y `api-client` mínimos, `design-tokens` con valores de relleno. Nadie los importa |
| `pos-system-app` | Plantilla de Expo SDK 57, sin funciones. Su Dockerfile sigue en `node:22-alpine` |
| Lockfiles | Dos: el raíz (server, app, packages) y el del client, con su propio `pnpm-workspace.yaml` |
| Despliegue (#24, #25) | Imágenes `linux/arm64` en GHCR, Coolify, migraciones aparte |

El PR #170 (borra columnas legadas de la autenticación) estaba abierto al escribir
esto; no bloquea el plan.

### Qué se reutiliza

| Pieza | Sirve tal cual | Qué falta |
|-------|----------------|-----------|
| `getActor()` | Roles, organización, tienda y activación del aislamiento | Aceptar una credencial que no sea la cookie |
| Funciones `*ForActor` (ventas, ítems, abonos, turnos, borrado de movimientos) y `recordStockMovement` | Reglas, bloqueos y transacciones, ya probadas contra PostgreSQL | Las lecturas de catálogo, clientes y ventas siguen dentro de las actions |
| Esquemas Zod (`*.schemas.ts`) | Validan la entrada de la API | Algunos módulos validan sin archivo propio; los formularios usan además Yup |
| `ActionResponse` | Su `status` ya es el código HTTP | Fijar la forma pública del error; `serializeDecimals` en la salida |
| Better Auth | Usuarios, sesiones, revocación, auditoría de ingreso | Credencial para clientes sin navegador |
| `StorageProvider` (#23) | Imágenes detrás de una interfaz; ya hay `POST /api/images` | Con Express, el volumen está montado solo en el client |
| `audit()` (#27) | Misma transacción que el cambio | Registrar desde qué cliente se hizo |
| Pruebas | 22 archivos `*.db.test.ts` en actions, contratos por rol y 11 specs E2E | Pruebas HTTP de los endpoints |

## 3. Cuándo empezar

La Fase 0 se puede hacer ya. La Fase 1 empieza solo si se cumple todo:

1. Eliab aprueba un consumidor concreto y su spec (E3).
2. El aislamiento por organización está activo y comprobado en producción.
3. No hay incidentes abiertos en venta, caja o inventario.

#139 (Prisma) no bloquea la API en el client. Sí conviene resolverlo antes de
mover Prisma a un paquete compartido, para no cambiar el generador dos veces.

## 4. Cuándo pasar a un servicio Express aparte

Con cualquiera de estos motivos, medido y no supuesto:

- La API necesita desplegarse a un ritmo distinto que la web.
- El tráfico de la API empeora la web.
- Hace falta un proceso largo: tiempo real (#34), colas o tareas programadas.
- Hay terceros integrados y la API necesita versiones y disponibilidad propias.

En ese caso las funciones `*ForActor`, los esquemas, el acceso a datos con
aislamiento y la configuración de Better Auth pasan a un paquete compartido, y
`getActor()` recibe las cabeceras como parámetro en vez de leerlas de
`next/headers`.

## 5. Qué exponer primero

El orden sigue lo que necesita un cliente para vender, que es además donde la
lógica ya está separada de Next.

| Orden | Módulos | Por qué |
|-------|---------|---------|
| 1 | Credencial y `GET /me` | Sin identidad no hay nada más |
| 2 | Lecturas para vender: productos (búsqueda, código, SKU), tiendas, vendedores, medios de pago, clientes | Sin escrituras: prueba el contrato con poco riesgo |
| 3 | Turnos: abrir, estado, contar y cerrar | Vender exige turno abierto; ya son `*ForActor` |
| 4 | Ventas, anulación y abonos | El valor principal; ya son transacciones probadas |
| 5 | Catálogo, compras, proveedores, usuarios y reportes | Solo si un consumidor lo pide |

Si el consumidor aprobado solo consulta, se hacen los pasos 1 y 2 y se para.

## 6. `pos-system-server`, `packages/*`, la app y los lockfiles

- **`pos-system-server`:** la carpeta se queda. Es dueña del schema, las
  migraciones y la imagen `migrate`. El proceso Express se congela (E6). Su
  `JWT_SECRET` quedó del plan con JWT propio y se puede quitar.
- **`dto-types` y `api-client`:** se quedan congelados hasta el primer consumidor
  en TypeScript. Antes de usarlos hay que alinear `api-client` con el contrato
  real (hoy supone otra forma de error y un token que nadie emite).
- **`design-tokens`:** **[PROPUESTA]** borrarlo; se crea de nuevo si hay app.
- **App Expo (D7):** salir de `pnpm-workspace.yaml` y de la copia de
  `package.json` del Dockerfile del server.
  Al retomarla (#30), actualizar la plantilla antes de programar.
- **Lockfiles (D5):** sacar la app primero, porque usa otra versión de React
  (19.2.3 frente a 19.3.1). Después: sumar el client al workspace raíz, mover sus
  `overrides`, borrar su lockfile y su `pnpm-workspace.yaml`, y ajustar
  Dockerfile, CI y la ruta de `prisma generate`. No es requisito de la
  API.

## 7. Requisitos de despliegue de la API

### En el client (propuesta)

- `/api/v1/*` entra en las rutas públicas del middleware: hoy una petición sin
  cookie se redirige al login. Cada handler llama a `requireActor()`
  (`test/route-handlers-guard.test.mjs` ya lo exige).
- La API usa su propia credencial y **no acepta la cookie de la web**: los route
  handlers no traen la comprobación de origen de las server actions.
- Límite de peticiones propio: el de Better Auth solo cubre `/api/auth/*`. La IP
  sale de las mismas cabeceras (`x-real-ip`, ver
  [`auth-better-auth.md`](../deployment/auth-better-auth.md)).
- Límite de tamaño del cuerpo, sin CORS abierto y sin cookies ni `Authorization`
  en los logs.
- Cambios compatibles dentro de `v1`: una app instalada no se actualiza con el
  despliegue.

### Si es Express

Todo lo anterior, más:

- **`trust proxy` (A12):** `app.set('trust proxy', 1)` con Traefik como único
  salto. Hoy no está puesto y todos los clientes compartirían el límite de 300
  peticiones por minuto. Nunca `true` (permite falsear la IP). Con otro proxy
  delante hay que contar los saltos de nuevo y probarlo.
- Redactar `cookie` y `authorization` en `pino-http`, que registra las cabeceras.
- Montar health y readiness antes del límite de peticiones.
- Dominio y TLS en Coolify, mismo rol `pos_app` y mismo SHA que el client, con
  `migrate` antes.
- Un volumen compartido u otro `StorageProvider` si la API sube imágenes.

## 8. Costo en el VPS

El VPS es compartido con otras apps en producción y ya usa swap.

| Opción | Memoria extra | Otros costos |
|--------|---------------|--------------|
| API en el client | Ningún proceso nuevo | Crece con el tráfico **[NO VERIFICADO]** |
| Express con dominio | El esqueleto ocupa hoy unos 50 MB (RAM más swap). Con Prisma y la lógica, se estiman 150 a 300 MB **[NO VERIFICADO]** | Más conexiones a PostgreSQL, otra imagen que desplegar y vigilar |

La cifra de 50 MB sale de una lectura puntual de `node dist/server.js` el 7-dic,
sin acceso a Docker para confirmar el contenedor ni medirlo con carga. Como
referencia, los procesos Next del mismo host ocupaban entre 170 y 270 MB.

Costo en dinero: no se prevé pago adicional mientras quepa en el VPS actual
**[NO VERIFICADO]**. Antes de sumar un servicio, medir con `docker stats` una
semana.

## 9. Riesgos

| Riesgo | Cómo se controla |
|--------|------------------|
| Dos entradas (web y API) con reglas distintas | Ambas llaman a la misma función; ninguna regla en el handler |
| Venta duplicada por un reintento de red | Clave de idempotencia antes de exponer ventas (hoy no existe) |
| Credencial robada | Revocable, con vencimiento, ligada a un usuario y a su rol |
| Una consulta de la API ve otra organización | `getActor()` obligatorio y RLS activo; prueba HTTP con dos organizaciones |
| Se filtran costos al administrador | Reusar los `select` por rol y probarlos también por HTTP |
| Romper una app instalada | Solo cambios aditivos en `v1` |
| Sin respaldos al abrir otra puerta de escritura | Decidirlo con Eliab antes de tener datos reales de clientes |
| La API se queda a medias | Cada paso de la sección 5 es útil solo; se puede parar en cualquiera |

## 10. Fases y tareas

| Fase | Contenido | Empieza |
|------|-----------|---------|
| 0 | Limpieza y aislamiento comprobado | Ya |
| 1 | Credencial y base de `/api/v1` | Con las condiciones de la sección 3 |
| 2 | Lecturas, turnos y ventas | Tras la Fase 1 |
| 3 | Express aparte | Solo con un motivo de la sección 4 |

### Tareas listas para convertir en issues

No se han creado. Tamaño: S (hasta un día), M (2 a 3 días), L (una semana)
**[NO VERIFICADO]**.

#### Fase 0

| ID | Título | Criterios de aceptación | Depende de | Tam. |
|----|--------|-------------------------|------------|------|
| API-01 | Activar y comprobar el aislamiento por organización en producción (ops) | Fases 1 y 2 de `aislamiento-bd.md` hechas; `pos_app` sin `SUPERUSER` ni `BYPASSRLS`; vuelta atrás revisada contra la configuración real | #26 | S |
| API-02 | Sacar `pos-system-app` del workspace | Lockfile raíz sin Expo; imagen del server construye | E4 | S |
| API-03 | Unificar los lockfiles | Un solo `pnpm-lock.yaml`; CI e imágenes arm64 funcionan | E5, API-02 | M |
| API-04 | Quitar restos del plan anterior | Sin `JWT_SECRET` del server ni `NEXT_PUBLIC_API_URL` sin uso; `design-tokens` borrado | E1 | S |
| API-05 | Dejar de desplegar `pos-server` | Recurso retirado en Coolify, imagen sin publicar y guías actualizadas; la imagen `migrate` sigue igual | E6 | S |

#### Fase 1

| ID | Título | Criterios de aceptación | Depende de | Tam. |
|----|--------|-------------------------|------------|------|
| API-06 | Escribir el contrato de la API para el consumidor aprobado | Endpoints, errores, paginación, versión y permisos por rol, aprobados por Eliab | E3 | M |
| API-07 | Autenticar clientes sin navegador | Opción de Better Auth elegida y probada en 1.7.29 **[NO VERIFICADO]**; credencial revocable; `requireActor()` la acepta; auditada. Si necesita tablas, Eliab aprueba la migración | API-06 | L |
| API-08 | Crear la base de `/api/v1` y `GET /me` | Ruta pública en el middleware, cookie rechazada, límite de peticiones, formato de error único y prueba HTTP en CI | API-07 | M |

#### Fase 2

| ID | Título | Criterios de aceptación | Depende de | Tam. |
|----|--------|-------------------------|------------|------|
| API-09 | Exponer las lecturas para vender | Consulta compartida entre action y endpoint; pruebas por rol y entre organizaciones | API-01, API-08 | M |
| API-10 | Exponer turnos | Mismas reglas que la web, con conteo ciego; pruebas HTTP | API-09 | M |
| API-11 | Evitar ventas y abonos duplicados al reintentar | Repetir la petición con la misma clave no crea otro registro; Eliab aprueba el cambio de schema | API-06 | M |
| API-12 | Exponer ventas, anulaciones y abonos | Usa las funciones actuales; stock y caja cuadran en pruebas con PostgreSQL | API-10, API-11 | L |

#### Fase 3 (sin issues hasta que se cumpla la sección 4)

1. Resolver #139 (Prisma).
2. Mover el núcleo compartido a un paquete (requiere API-03).
3. Montar la API en Express con los requisitos de la sección 7.
4. Desplegarla en Coolify y medir memoria y conexiones.
5. Pasar los consumidores y retirar los route handlers.

## Qué queda del plan anterior

- Se conservan: el monorepo, el schema en `pos-system-server` y todo lo ya
  aplicado en la base (UUIDv7, `Decimal`, RLS, esquema de autenticación).
- Quedan sin efecto si se aprueba esto: el JWT propio con EdDSA y refresh
  (reemplazado por Better Auth en #19), la extracción en 15 módulos, borrar
  `src/actions/` y las recetas R4, R5 y R8.
