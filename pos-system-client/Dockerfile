# syntax=docker/dockerfile:1
# check=skip=InvalidDefaultArgInFrom  (a propósito: la versión viene de .nvmrc)

# pos-system-client — imagen de producción (Next.js standalone)
#
# BUILD CONTEXT = raíz del repo: el cliente necesita pos-system-server/prisma/
# para `prisma generate` (el server es dueño del schema desde Fase 1). La imagen
# replica el layout del monorepo en /app/pos-system-client + /app/pos-system-server
# durante el build; en runtime solo queda el output standalone.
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
WORKDIR /app/pos-system-client
# El schema y prisma.config.ts deben existir antes del install: postinstall
# corre `prisma generate`.
COPY pos-system-server/prisma /app/pos-system-server/prisma
COPY pos-system-client/package.json pos-system-client/pnpm-lock.yaml pos-system-client/prisma.config.ts ./
RUN pnpm install --frozen-lockfile

# ---- stage 2: build ----
FROM base AS builder
WORKDIR /app/pos-system-client
COPY --from=deps /app/pos-system-client/node_modules ./node_modules
COPY --from=deps /app/pos-system-client/src/generated ./src/generated
COPY --from=deps /app/pos-system-server/prisma /app/pos-system-server/prisma
COPY pos-system-client/ ./
# Regenera el cliente Prisma y compila Next.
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
# .next/standalone (pos-system-client/server.js + el node_modules trazado con
# enlaces relativos). Se copia el árbol entero a /app. static/ y public/ no los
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
