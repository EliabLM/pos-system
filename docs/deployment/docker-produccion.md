# Imágenes de producción y health checks

> **Alcance:** Dockerfiles de producción, health checks y canal de migraciones.
> Implementado en #24 (CC-POS-16). La publicación en GHCR y la guía de recursos
> de Coolify están en [`estrategia-despliegue.md`](./estrategia-despliegue.md) (#25).
>
> **Fecha:** 2026-12-02 · **Estado:** vigente (CI construye las imágenes
> `linux/arm64` en cada PR; `build-push.yml` las publica al fusionar en `main`).

## Resumen

| Servicio | Dockerfile / target | Usuario | Puerto | `HEALTHCHECK` |
|----------|---------------------|---------|--------|----------------|
| `client` | `pos-system-client/Dockerfile` (runner) | `node` (uid 1000) | 3000 | `GET /api/health` |
| `server` | `pos-system-server/Dockerfile` (runner) | `node` | 3001 | `GET /api/v1/health` |
| `migrate` | `pos-system-server/Dockerfile` target `migrate` | `node` | — (one-shot) | — |

- **Node:** el de `.nvmrc` (única fuente), imagen `node:<versión>-bookworm-slim`.
  Debian, no Alpine: Prisma necesita glibc y openssl 3. Docker no puede leer un
  archivo para resolver el `FROM`, así que los Dockerfiles declaran
  `ARG NODE_VERSION` sin valor y quien construye lo pasa:
  `docker build --build-arg NODE_VERSION="$(cat .nvmrc)" …` (CI y compose lo
  hacen). No hay versión escrita en los Dockerfiles.
- **Build context:** la raíz del repo. Las dos imágenes instalan con el
  `pnpm-lock.yaml` raíz (`pnpm install --frozen-lockfile --filter <miembro>...`,
  #240), así que copian el `package.json` de cada miembro; las dos necesitan
  además `packages/core` y `pos-system-server/prisma/`.
- **Runtime sin devDependencies** y **usuario no root** en las tres.

## Client (Next.js standalone)

`next.config.ts` usa `output: 'standalone'` con
`outputFileTracingRoot = <repo>/` explícito. El output reproduce el layout del
monorepo:

```
.next/standalone/              # espejo del monorepo; se copia entero a /app
├── node_modules/.pnpm/        # dependencias trazadas (sin devDependencies)
└── pos-system-client/
    ├── server.js              # entrypoint
    ├── .next/server/          # sin cliente Prisma: la web no toca la base
    └── node_modules/          # enlaces al node_modules raíz
```

El runner copia `.next/standalone/` a `/app` y arranca `node server.js` desde
`/app/pos-system-client`, con `.next/static` y `public` copiados aparte (Next no
los incluye).

El contenedor de la web arranca solo con `API_INTERNAL_URL` (más `PORT` y
`HOSTNAME`): sin `DATABASE_URL`, `DIRECT_URL`, `S3_*` ni `UPLOADS_DIR`, y sin
directorio de imágenes (#680, [ADR 0002](../adr/0002-nucleo-unico-con-dos-entradas.md)).
Las imágenes de producto las suben y sirven la API y su bucket
([`imagenes-producto.md`](./imagenes-producto.md)).

La imagen del client no genera Prisma (#680): instala con `--ignore-scripts`,
compila el núcleo con `tsc` sobre el cliente Prisma que ya está en el repo
(`packages/core/src/generated`) y compila Next, que solo importa del núcleo tipos,
enums y funciones puras. No copia `pos-system-server/prisma/`. Next empaqueta lo
que usa: el runner no lleva `packages/core`.

## Server (Express)

`tsc` → `dist/` y `node dist/server.js`. No aplica migraciones. Desde #242 usa
el núcleo (`@pos/core`, compilado en `packages/core/dist`) para las sesiones y el
actor, con Prisma como `pos_app`. `/api/v1/ready` sigue comprobando la base con su
propio pool `pg` de una conexión (`SELECT 1`). En producción no arranca sin
`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` y `WEB_URL` (origen de la web; sin bucket,
las URL de imagen de producto apuntan a ella, #291). Con las variables `S3_*` sube
y sirve las imágenes desde el bucket (#347). Su imagen trae también el script que
copia el volumen de la web al bucket (`/app/packages/core/dist/scripts/copy-images-to-bucket.js`).

Sus instalaciones usan `--no-optional`. pnpm enlaza como dependencias opcionales
los peers opcionales que otro miembro del workspace ya trae (Next, React Native);
sin la bandera, el `node_modules` de producción pasa de 107 MB a 1,3 GB. Una
dependencia nueva del server que necesite un binario opcional por plataforma
(`@esbuild/*`) no se instalaría: la prueba de la imagen en la CI lo detecta.
`sharp` (imágenes, #347) es el caso: el Dockerfile instala aparte su binario de
la plataforma, en la versión que pide el `sharp` instalado
(`scripts/docker/sharp-binary.mjs`), y la CI comprueba en la imagen arm64 que
convierte una imagen a WebP.

## Health checks

| Ruta | Tipo | Qué comprueba | Respuesta |
|------|------|---------------|-----------|
| `GET /api/health` (client) | liveness | el proceso responde | siempre 200 `{status:"ok"}` |
| `GET /api/ready` (client) | readiness | la API contesta `/api/v1/ready` (3 s de plazo); la web no tiene base | 200 `{status:"ready"}` / 503 `{status:"unavailable"}` |
| `GET /api/v1/health` (server) | liveness | el proceso responde | 200 `{status:"ok"}` |
| `GET /api/v1/ready` (server) | readiness | `SELECT 1` contra Postgres | 200 `{status:"ready"}` / 503 `{status:"unavailable"}` |

- Las rutas de salud son **públicas** (no pasan por el middleware de sesión): las
  consulta el orquestador, no un usuario.
- El `HEALTHCHECK` de las imágenes usa la **liveness**: si Postgres se cae, el
  contenedor no se reinicia en bucle; la readiness es la que retira tráfico.
- El cuerpo del 503 no incluye el error del driver (host, puerto, credenciales).
- El `HEALTHCHECK` usa `node -e "fetch(...)"`: las imágenes slim no traen `curl`
  ni `wget`.
- Una conexión ociosa que muere (reinicio de Postgres) no tumba el server: el
  pool de `pg` tiene listener de `error` y la siguiente comprobación responde
  503 (o 200 si la base ya volvió).

## Migraciones (fuera del arranque de la app)

Ninguna app aplica migraciones. El servicio `migrate` de `docker-compose.yml`
(target `migrate` de la imagen del server) corre `prisma migrate deploy` una vez
y `server` espera a que termine (`service_completed_successfully`); `client` espera a que `server` esté sano.

- **Local:** el mismo servicio usa el usuario de `POSTGRES_*`.
- **Producción:** el recurso `migrate` apunta `DATABASE_URL` al rol migrador
  (`pos_migrator`, con DDL) y el del `server`/`client` a `pos_app` (non-owner;
  ver `pos-system-server/scripts/db/rls-roles.sql` y
  [`estrategia-despliegue.md`](./estrategia-despliegue.md)).
- Las migraciones se mantienen aditivas/compatibles hacia atrás para que volver
  a una imagen anterior de la app no rompa la base.

## Tamaño medido

Run 46980757092 (PR #96, `linux/arm64`, qemu, sin publicar): `pos-system-client`
**133 MiB**, `pos-system-server` **85 MiB**, target `migrate` **268 MiB**; uid
1000 en las tres. El client baja de 156 MiB (#24, run 46959100605) a 133 MiB al
quitar `rhel-openssl-3.0.x` de `binaryTargets`: ese engine viajaba en las trazas
de cada ruta. La imagen anterior del client partía de 1,3 GB de `node_modules` +
1,2 GB de `.next`.

Con el núcleo en el server (#242): `pos-system-server` pasa de 285 a **371 MiB**
y `migrate` baja de 770 a **722 MiB** (CI del PR #274 frente al del #273).

## CI

`.github/workflows/pr-ci.yml` → job `docker-arm64`:

1. Construye `client`, `server` y el target `migrate` para `linux/arm64`
   (arquitectura de Oracle) en un runner arm64 (`ubuntu-24.04-arm`), sin
   publicar y sin QEMU. La versión de Node sale de
   `.nvmrc` (`--build-arg NODE_VERSION="$(cat .nvmrc)"`), la misma que usa
   `setup-node` en el resto del workflow.
2. Reporta en el resumen del run el tamaño de cada imagen y el uid del
   contenedor (`docker run … id -u`); falla si alguna corre como root.
3. Antes del reporte, en una red sin internet: el migrador aplica todas las
   migraciones en un PostgreSQL vacío y `client` y `server` responden readiness.

## Conexión a la base (Prisma 7)

- El cliente usa `@prisma/adapter-pg` (node-postgres); no hay query engine.
  El pool tiene por defecto 10 conexiones, el valor de `pg`; `connection_limit`
  en la URL lo cambia. También se respetan `pool_timeout` (10 s por defecto) y
  `schema` (`packages/core/src/adapters/prisma/pg-pool-config.ts`).
- La sesión se fija en UTC al conectar (`-c TimeZone=UTC`). Un pooler como
  PgBouncer tendría que admitir ese parámetro de arranque; hoy no hay pooler.
- `sslmode=require` en la URL ahora **verifica el certificado**. Con un
  certificado autofirmado se usa `sslmode=no-verify`.
- Las URLs de migración salen de `pos-system-server/prisma.config.ts`:
  `DIRECT_URL` y, si falta, `DATABASE_URL`.

Así el VPS nunca compila: solo descarga una imagen ya construida y validada.

## Deuda y decisiones abiertas

- **El migrador lleva el núcleo:** parte de la misma instalación que compila el
  server, aunque solo necesita el CLI de Prisma.