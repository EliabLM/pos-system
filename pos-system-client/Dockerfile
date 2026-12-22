# syntax=docker/dockerfile:1
# check=skip=InvalidDefaultArgInFrom  (a propósito: la versión viene de .nvmrc)

# pos-system-client — imagen de producción (Next.js standalone)
#
# BUILD CONTEXT = raíz del repo: instala con el lockfile único del workspace y
# necesita packages/core (el núcleo, #241) y pos-system-server/prisma/ para
# `prisma generate` (el server es dueño del schema desde Fase 1). El build usa el layout del monorepo en /app; en
# runtime solo queda el output standalone.
#
# Debian (bookworm-slim), no Alpine: bcrypt y sharp traen binarios para glibc.
# Node y pnpm siguen la versión fijada en .nvmrc / package.json.
#
# La app NO aplica migraciones: las corre el servicio `migrate`
# (`prisma migrate deploy`, ver docker-compose.yml) con el rol migrador.
# Ver docs/deployment/docker-produccion.md.
#
# La versión de Node es la de .nvmrc (única fuente). Docker no puede leer un
# archivo para resolver el FROM, así que hay que pasarla:
#   docker build --build-arg NODE_VERSION="$(cat .nvmrc)" ...
# CI y docker-compose lo hacen; ver docs/deployment/docker-produccion.md.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1
# npm y no Corepack: Node 25+ ya no lo incluye y así no cambia al subir de versión.
RUN npm install --global pnpm@10.7.1
# openssl y certificados raíz para las conexiones TLS.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# ---- stage 1: deps ----
FROM base AS deps
WORKDIR /app
# Manifiestos de todos los importadores del lockfile raíz; solo se instala el
# client y sus dependencias.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY pos-system-client/package.json pos-system-client/
COPY pos-system-server/package.json pos-system-server/
COPY packages/dto-types/package.json packages/dto-types/
COPY packages/api-client/package.json packages/api-client/
COPY pos-system-app/package.json pos-system-app/
# El núcleo y el schema deben existir antes del install: el postinstall de
# @pos/core corre `prisma generate` y lo compila.
COPY packages/core packages/core
COPY pos-system-server/prisma pos-system-server/prisma
RUN pnpm install --frozen-lockfile --filter pos-system-client...

# ---- stage 2: build ----
FROM deps AS builder
WORKDIR /app/pos-system-client
COPY packages/dto-types /app/packages/dto-types
COPY packages/api-client /app/packages/api-client
RUN pnpm --filter @pos/dto-types build && pnpm --filter @pos/api-client build
COPY pos-system-client/ ./
# Regenera el cliente Prisma, compila el núcleo y compila Next.
RUN pnpm build

# ---- stage 3: runner (sin devDependencies, usuario no root) ----
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Volumen de imágenes de producto (UPLOADS_DIR=/app/uploads en compose): el
# usuario node debe poder escribir.
RUN mkdir -p /app/uploads && chown node:node /app/uploads

# `output: 'standalone'` reproduce el layout del monorepo dentro de
# .next/standalone (pos-system-client/server.js + el node_modules raíz trazado,
# con enlaces relativos). Se copia el árbol entero a /app. static/ y public/ no los
# copia Next y van aparte.
COPY --from=builder --chown=node:node /app/pos-system-client/.next/standalone/ /app/
COPY --from=builder --chown=node:node /app/pos-system-client/.next/static /app/pos-system-client/.next/static
COPY --from=builder --chown=node:node /app/pos-system-client/public /app/pos-system-client/public

WORKDIR /app/pos-system-client
USER node
EXPOSE 3000

# Liveness (no toca la BD): el contenedor está vivo; /api/ready es la readiness.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server.js"]
