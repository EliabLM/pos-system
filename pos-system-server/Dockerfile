# syntax=docker/dockerfile:1
# check=skip=InvalidDefaultArgInFrom  (a propósito: la versión viene de .nvmrc)

# pos-system-server — imagen de producción (Express 5 + TypeScript)
#
# BUILD CONTEXT = raíz del repo (pnpm workspace + pnpm-lock.yaml raíz, instalación
# --frozen-lockfile). Hoy el server es un esqueleto (health + readiness); los
# módulos de dominio llegan en Fase 2.
#
# La app NO aplica migraciones al arrancar. Las corre el target `migrate`
# (`prisma migrate deploy`, servicio `migrate` del compose) con el rol migrador.
# Ver docs/deployment/docker-produccion.md.
#
# Node/pnpm siguen .nvmrc y el packageManager del repo.
#
# La versión de Node es la de .nvmrc (única fuente). Docker no puede leer un
# archivo para resolver el FROM, así que hay que pasarla:
#   docker build --build-arg NODE_VERSION="$(cat .nvmrc)" ...
# CI y docker-compose lo hacen; ver docs/deployment/docker-produccion.md.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
# npm y no Corepack: Node 25+ ya no lo incluye y así no cambia al subir de versión.
RUN npm install --global pnpm@10.7.1
# Prisma (CLI de migraciones) y pg necesitan openssl/ca-certificates.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Importer manifests: pnpm --frozen-lockfile exige los importadores del lockfile
# raíz. Solo se instala el server y sus dependencias.
FROM base AS manifests
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY pos-system-server/package.json pos-system-server/
COPY pos-system-client/package.json pos-system-client/
COPY packages/core/package.json packages/core/
COPY packages/dto-types/package.json packages/dto-types/
COPY packages/api-client/package.json packages/api-client/
COPY packages/design-tokens/package.json packages/design-tokens/
COPY pos-system-app/package.json pos-system-app/

# ---- stage 1: deps (dev incluido, para compilar y migrar) ----
FROM manifests AS deps
RUN pnpm install --frozen-lockfile --filter @pos/server...

# ---- stage 2: build (tsc → dist) ----
FROM deps AS builder
COPY pos-system-server ./pos-system-server
RUN pnpm --filter @pos/server build

# ---- stage 3: dependencias de producción (sin devDependencies) ----
FROM manifests AS prod-deps
# --ignore-scripts: sin CLI de Prisma no hay postinstall que ejecutar; el motor
# de migraciones vive en la imagen `migrate`, no en el runtime.
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter @pos/server...

# ---- stage 4: migraciones (one-shot, rol migrador) ----
FROM builder AS migrate
WORKDIR /app/pos-system-server
# Sin el aviso de actualización: sugiere `prisma@latest`, que es la 8 RC.
ENV PRISMA_HIDE_UPDATE_MESSAGE=1
USER node
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ---- stage 5: runner (sin devDependencies, usuario no root) ----
FROM base AS runner
WORKDIR /app/pos-system-server
ENV NODE_ENV=production \
    PORT=3001

# pnpm enlaza pos-system-server/node_modules → ../../node_modules/.pnpm: se
# conservan las dos capas.
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/pos-system-server/node_modules ./node_modules
COPY --from=builder /app/pos-system-server/dist ./dist
COPY --from=builder /app/pos-system-server/package.json ./package.json

USER node
EXPOSE 3001

# Liveness: /api/v1/ready comprueba la BD (no se usa aquí para no reiniciar el
# contenedor cuando Postgres se cae; la readiness la evalúa el orquestador).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3001/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "dist/server.js"]
