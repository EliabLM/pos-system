# Estrategia de despliegue

> **Objetivo:** cómo se construye, publica y ejecuta el monorepo, con un único
> entorno de producción y sin compilar en el VPS.
>
> **Fecha:** 2026-08-10 · **Actualizado:** 2026-12-08 (#277) · **Estado:** vigente
>
> **Decisiones de infraestructura:** ADR-004 y ADR-016. Imágenes `linux/arm64`
> en GHCR, un recurso de Coolify por contenedor (tipo *Docker Image*), base de
> datos propia en Coolify y builds **solo** en GitHub Actions. El
> `docker-compose.yml` del repo es exclusivamente para local.

## Resumen

| Entorno | Plataforma | Base de datos | Artefacto que corre |
|---------|-----------|---------------|---------------------|
| **Local** (dev y pruebas) | `docker compose up` | Postgres 17 del propio compose (`127.0.0.1`) | Build local con los Dockerfiles de producción |
| **Producción** | Coolify en el VPS (Oracle Cloud, ARM64) | Recurso PostgreSQL de Coolify | Imágenes `linux/arm64` publicadas en GHCR |

No hay staging remoto. Cada cambio se valida en local y en el CI del PR; al
fusionar en `main` se publica la imagen, y el despliegue se aprueba y lanza a
mano. El VPS descarga imágenes: nunca compila.

## Pipeline: de `main` a Coolify

```
PR ──► pr-ci.yml (checks + e2e + docker-arm64 → pos-p0)
          │
          ▼ merge en main
      build-push.yml
          ├── docker buildx --platform linux/arm64
          └── push a GHCR con tag <sha> y latest
                  │
                  ▼ workflow_dispatch deploy=true
          job deploy (environment "production" → aprobación manual)
                  │
                  ▼ POST webhook (secret COOLIFY_WEBHOOK)
          Coolify descarga la imagen y hace el rollout
```

### Imágenes publicadas

Workflow: [`.github/workflows/build-push.yml`](../../.github/workflows/build-push.yml).
Corre en `push` a `main` y, a mano, con `workflow_dispatch`.

| Imagen | Dockerfile / target | Contenido |
|--------|---------------------|-----------|
| `ghcr.io/<owner>/pos-system-client` | `pos-system-client/Dockerfile` | Next.js standalone (`node server.js`, :3000) |
| `ghcr.io/<owner>/pos-system-server` | `pos-system-server/Dockerfile` (`runner`) | Express (`node dist/server.js`, :3001) |
| `ghcr.io/<owner>/pos-system-migrate` | `pos-system-server/Dockerfile` (`migrate`) | `prisma migrate deploy` one-shot |

- `<owner>` va en minúsculas (`eliablm`), como exige GHCR.
- Cada imagen lleva **dos tags**: el SHA completo del commit (trazabilidad y
  rollback) y `latest`. El SHA es el recomendado para fijar la versión.
- El push usa el `GITHUB_TOKEN` del workflow (`packages: write`): no hay ningún
  PAT en el repo.
- Un PR **no** publica nada: el CI solo construye para validar.

### Despliegue manual y aprobado

El job `deploy` del mismo workflow se pide a mano y pasa por el environment
`production`, que tiene revisores obligatorios en GitHub: hasta que Eliab
aprueba, Coolify no recibe nada.

```bash
# tras fusionar en main (o cuando se quiera redesplegar la imagen actual)
gh workflow run build-push.yml -f deploy=true
```

El job llama al webhook del recurso de Coolify con `curl` (`POST`). Si el
secreto no existe, escribe un aviso y termina sin fallar, así que el repo sigue
publicando imágenes aunque el despliegue no esté configurado.

El webhook despliega **un solo recurso** y no sigue el
[orden del despliegue](#orden-del-despliegue-migrador-api-y-web). Cuando se
publican cambios para varios recursos, se despliegan a mano en Coolify, en ese
orden.

### Secretos de GitHub (los crea Eliab, nunca van al repo)

| Secreto | Para qué | Obligatorio |
|---------|----------|-------------|
| `COOLIFY_WEBHOOK` | URL del webhook del recurso de Coolify que se despliega | Solo para desplegar |
| `COOLIFY_TOKEN` | Token de API de Coolify; se envía como `Authorization: Bearer` | Solo si la API de Coolify está protegida |

Además, en **Settings → Environments → `production`** hay que añadir los
revisores que aprueban el despliegue. Y en Coolify, una credencial de registro
para GHCR (usuario de GitHub + PAT con `read:packages`): los paquetes son
privados aunque el repo sea visible. Ese PAT se guarda **en Coolify**, no en
GitHub Actions.

## Producción: Coolify sobre el VPS

```
VPS (Oracle Cloud, ARM64)
└── Coolify
    ├── proxy TLS (Traefik interno)
    ├── client        Docker Image  → pos.posagil.com
    ├── server        Docker Image  → api.posagil.com
    ├── migrate       Docker Image  → one-shot, sin puerto ni dominio
    ├── PostgreSQL 17 recurso de Coolify → red privada, sin puerto público
    └── volumen pos-uploads (sin uso desde #680; lo borra Eliab)
```

- **Un recurso por contenedor** (tipo *Docker Image*). No se usa el
  `docker-compose.yml` en producción: es solo local.
- **Red:** los recursos comparten la red de Coolify. El client y el server
  resuelven Postgres por el nombre interno del recurso. Sin pooler. La web
  no se conecta a Postgres desde #680: habla solo con la API por su dirección
  interna (`API_INTERNAL_URL`).
- **TLS y dominios:** los gestiona el proxy de Coolify (Traefik, con Let's
  Encrypt). Ver [`auth-better-auth.md`](./auth-better-auth.md) para
  `BETTER_AUTH_URL`.
- **Postgres propio:** se crea como recurso *PostgreSQL 17* de Coolify con
  volumen persistente; no se expone a internet. Roles:
  - `pos_migrator`: dueño del schema y DDL (solo lo usa la imagen `migrate`).
  - `pos_app`: runtime sin DDL (lo usan client y server).

  Se crean con `pos-system-server/scripts/db/rls-roles.sql`. Las políticas por
  organización (RLS) están activas en producción desde el 7-dic-2026; cómo
  verificarlas y la vuelta atrás están en
  [`aislamiento-bd.md`](./aislamiento-bd.md).

### Publicación de la API

`pos-server` se publica en `https://api.posagil.com`:

- Con TLS y **solo a través de Traefik**.
- **El puerto 3001 no se expone** en el host: solo Traefik y la red interna de
  Coolify llegan a él. No se le agrega un mapeo de puertos.
- **Sin CDN delante** (el registro DNS apunta directo al VPS, sin el proxy de
  Cloudflare). La API cuenta un solo salto (`trust proxy` = 1): con otro delante,
  vería la IP del CDN y el límite de intentos sería compartido. Antes de poner
  uno hay que cambiar ese número (ver
  [`pos-system-server/README.md`](../../pos-system-server/README.md#producción)).

**Activa desde el 8-dic-2026** (#246, commit `bcf3ad2`), con certificado de
Let's Encrypt. Ops comprobó por HTTPS health, ready, docs, el inicio de sesión y
`/me`, que el puerto 3001 está cerrado y que las IP falsas se descartan.

Tras cada despliegue de la API se comprueba:

1. `https://api.posagil.com/api/v1/health` y `/api/v1/ready` responden 200.
2. `/api/v1/docs` carga.
3. Un usuario del negocio de pruebas inicia sesión y `/api/v1/me` responde.
4. El log no muestra "Rate limiting could not determine a client IP".

### Recursos a crear en Coolify

| Recurso | Tipo | Imagen | Puerto | Volumen | Health check |
|---------|------|--------|--------|---------|--------------|
| `pos-client` | Docker Image | `…/pos-system-client:<sha>` | 3000 | — (`pos-uploads` ya no se monta) | `/api/ready` (readiness: depende de la API) |
| `pos-server` | Docker Image | `…/pos-system-server:<sha>` | 3001 | — | `/api/v1/ready` (readiness) |
| `pos-migrate` | Docker Image (one-shot) | `…/pos-system-migrate:<sha>` | — | — | — |
| `pos-db` | PostgreSQL 17 (recurso de Coolify) | — | 5432 (interno) | volumen de datos | `pg_isready` |

- El `HEALTHCHECK` de las imágenes usa la **liveness** (`/api/health` y
  `/api/v1/health`) para no reiniciar en bucle si la base se cae. En Coolify,
  configura el health check del recurso con la **readiness** (`/api/ready` y
  `/api/v1/ready`): retira tráfico mientras Postgres no responde. Detalle en
  [`docker-produccion.md`](./docker-produccion.md).
- El client corre como `node` (uid 1000) y no guarda nada en disco.
- Sin dominio en `migrate` ni `pos-db`. Ni ellos ni `server` publican un puerto
  en el host.

### Variables de entorno (sin valores)

Se definen en cada recurso de Coolify. Ninguna se guarda en el repo; el
`.env.example` solo sirve para local.

**client**

| Variable | Para qué |
|----------|----------|
| `API_INTERNAL_URL` | Dirección interna de la API (`http://<servicio>:3001`): la web le reenvía `/api/*` (#669, [`web-por-la-api.md`](./web-por-la-api.md)). Sin ella nadie inicia sesión |
| `PORT` / `HOSTNAME` | `3000` / `0.0.0.0` |

**server**

| Variable | Para qué |
|----------|----------|
| `DATABASE_URL` | Conexión con el rol `pos_app` (sesiones, `/me` y readiness) |
| `DIRECT_URL` | Si está definida, también con `pos_app`; nunca con el migrador ni el superusuario |
| `BETTER_AUTH_SECRET` | Firma de las cookies de sesión (≥ 32 caracteres); desde #669 la única Better Auth es la de la API. Sin él no arranca |
| `BETTER_AUTH_URL` | `https://api.posagil.com`, el origen público de la API. Sin él no arranca |
| `WEB_URL` | `https://pos.posagil.com`, el origen público de la web: origen de confianza de Better Auth y canal Web de las sesiones que se inician ahí (#669); sin bucket, la API arma con él las URL de imagen de producto (#291). Sin él no arranca |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Bucket de imágenes de OCI Object Storage (#347, valores solo en Coolify). Las cinco o ninguna: con algunas no arranca. Sin ellas responde 503 a subir y servir imágenes y avisa en el log ([`imagenes-producto.md`](./imagenes-producto.md)) |
| `MAX_IMAGE_UPLOAD_MB` | Límite de subida de imágenes (por defecto 5) |
| `RESEND_API_KEY` | Llave de Resend propia de POS, solo de envío (#810, valor solo en Coolify; no es la de Alfolí). Sin ella la tarea del Aviso de vencimientos no corre y no sale ningún correo |
| `RESEND_API_URL` | Solo para pruebas (#812): dirección a la que va el envío en vez de la de Resend. El CI de las E2E y `pnpm verificar` la apuntan a un puerto cerrado con una llave de mentira, para que la sección Avisos de «Mi perfil» aparezca sin enviar ningún correo. No se define en producción |
| `EMAIL_DAILY_LIMIT` | Tope de correos de POS al día (#817), 80 por defecto: la cuenta de Resend permite 100 y se comparte con Alfolí. Ops lo busca en el chequeo diario en el registro de la API: `event` `email_daily_limit_reached` o `notice_retries_exhausted`, nivel `error` |
| `RESEND_WEBHOOK_SECRET` | Clave de firma (`whsec_…`) del webhook de Resend que avisa rebotes y quejas a `https://api.posagil.com/api/v1/email-events` (#816, valor solo en Coolify). Eventos: `email.bounced`, `email.complained` y `email.suppressed`. Sin ella (o vacía) la ruta responde 503 y ningún rebote frena una dirección; los correos siguen saliendo |
| `EMAIL_FROM` | Remitente de los correos; por defecto `POS Ágil <no-responder@posagil.com>` |
| `HTTPS_ENABLED` | Sin definir en producción |
| `PORT` / `LOG_LEVEL` | `3001` / `info` |

- **No se define `BETTER_AUTH_TRUSTED_ORIGINS`.** La API ya confía en su propio
  origen, en el de la web (`WEB_URL`) y en el esquema de la app móvil.
- **`JWT_SECRET` ya no existe** (se quitó en #242). Si queda en el recurso, se
  borra.

**migrate**

| Variable | Para qué |
|----------|----------|
| `DATABASE_URL` / `DIRECT_URL` | Conexión como `pos_migrator` (DDL) |

### Orden del despliegue: migrador, API y web

Los tres recursos usan imágenes del **mismo `<sha>`**, el del commit de `main`
que se despliega, y van en este orden:

1. **Migrador** (`pos-system-migrate:<sha>`).
2. **API** (`pos-server`, `pos-system-server:<sha>`).
3. **Web** (`pos-client`, `pos-system-client:<sha>`).

Cada paso empieza cuando el anterior terminó bien: el migrador sale con código 0
y la API responde `/api/v1/ready`. Así ninguna app corre contra un schema que
todavía no existe.

#### Migrador

Ninguna app aplica migraciones al arrancar (desde #24). Se ejecuta la imagen una
vez contra la base. En el VPS, con la red de Coolify y el rol migrador:

```bash
docker run --rm \
  --network <red-de-coolify> \
  -e DATABASE_URL='postgresql://pos_migrator:…@<host-interno>:5432/<db>' \
  ghcr.io/eliablm/pos-system-migrate:<sha>
```

- Solo descarga la imagen (`docker pull`): no compila. También vale crear el
  recurso `pos-migrate` en Coolify y lanzarlo como one-shot con su deploy.
- `prisma migrate deploy` es idempotente: sin migraciones nuevas no hace nada.
- Las migraciones se mantienen **aditivas y compatibles hacia atrás** para que
  volver a la imagen anterior de las apps no rompa la base.

### Imágenes de producto (#347)

Viven en un bucket de OCI Object Storage ([ADR 0005](../adr/0005-imagenes-en-object-storage-servidas-por-la-api.md)).
Orden del paso desde el volumen, el script de copia y qué pasa sin las variables:
[`imagenes-producto.md`](./imagenes-producto.md). El volumen `pos-uploads` del
client (montado en `/app/uploads`) se conserva hasta que Qa verifique las
imágenes; retirarlo es irreversible y lo decide Eliab.

### Rollback

Redesplegar la API y la web con el tag del SHA anterior (las imágenes se
conservan en GHCR). Las migraciones no se revierten.

## Local: `docker compose up`

Ver [`docker-local.md`](./docker-local.md). El compose es **solo local**:

- `db` publica `127.0.0.1:5432` (solo loopback, no todas las interfaces).
- `migrate` aplica `prisma migrate deploy` una vez; `server` y `client` esperan
  a que termine.
- La app móvil no va en el compose ni se despliega con él (#247). Su APK de pruebas
  sale en la Release `app-preview` (#290, ver `pos-system-app/README.md`).

## Fuera de alcance de este documento

- Configurar Coolify y el DNS: lo hace Ops (con Eliab para el DNS), siguiendo
  las tablas de arriba.
- Backups de Postgres y del volumen de subidas.
- Apagar el despliegue antiguo del usuario: es una acción suya, no del repo.

## Cómo actualizar este documento

- Cambia de imagen, tag o recurso de Coolify → actualiza las tablas de
  imágenes y recursos.
- Cambia una variable de entorno → actualiza la tabla y el `.env.example` de
  local si aplica.
- Cambia el flujo de despliegue → actualiza el diagrama y
  [`docker-produccion.md`](./docker-produccion.md).

## Puntos de no-regresión

- **Solo GitHub Actions compila.** El VPS únicamente descarga imágenes.
- **Producción no usa `docker-compose.yml`.** Ese archivo es de local; Coolify
  usa un recurso por contenedor.
- **Postgres no se publica a internet** ni en local (loopback) ni en producción
  (red privada de Coolify).
- **Secretos solo en GitHub Actions y Coolify.** Nunca en el repo, issues ni PR.
- Las apps no aplican migraciones; el paso `migrate` es explícito y previo.
- El orden es migrador, API y web, con imágenes del mismo SHA.
- Cada despliegue usa un tag por SHA; `latest` es solo comodidad.
