# pos-system

Sistema POS (Point of Sale) multi-tenant en migración de monolito a 3 proyectos.

## Descripción

Sistema de punto de venta multi-tenant (multi-organization) construido sobre Next.js 15, Prisma/PostgreSQL y autenticación con Better Auth (correo y contraseña). Soporta gestión de productos, marcas, categorías, ventas, pagos, movimientos de stock, usuarios y tiendas con RBAC (propietario/administrador). Despliegue propio: imágenes ARM64 en GHCR sobre Coolify, con Postgres del mismo Coolify.

El proyecto está en plena migración incremental (strangler-fig) desde un monolito Next.js hacia una arquitectura de 3 componentes:

- **`pos-system-client/`** — Web POS (Next.js 15 App Router, React 19, Prisma, shadcn/ui, Zustand, TanStack Query). Contiene toda la lógica de negocio hoy.
- **`pos-system-server/`** — API backend (Express 5 + TypeScript, Clean Architecture + SOLID). Scaffold listo, sin módulos de dominio todavía.
- **`pos-system-app/`** — App móvil (Expo SDK 58 + React Native + expo-router). Scaffold listo, sin features de negocio todavía.
- **`packages/`** — Paquetes compartidos: `core` (núcleo), `dto-types` y `api-client` (generados del contrato OpenAPI de la API).

## Stack

- **Frontend**: Next.js 15, React 19, Tailwind CSS v4, shadcn/ui, TanStack Query + Table, Zustand, Recharts
- **Backend**: Express 5, TypeScript, Vitest, Zod validation (Node 24 LTS)
- **Mobile**: Expo SDK 58, expo-router
- **DB**: PostgreSQL 17 + Prisma ORM 6
- **Auth**: Better Auth (sesiones en BD, límite de intentos de login), RBAC propietario/administrador
- **Infra**: GitHub Actions (imágenes ARM64 en GHCR) + Coolify en Oracle Cloud (VPS ARM)

## Documentación

Toda la documentación vive en `docs/`. Empezar por [`docs/STATUS.md`](docs/STATUS.md) — estado actual y próximo paso.

- [`docs/planning/migracion-3-proyectos.md`](docs/planning/migracion-3-proyectos.md) — plan de migración detallado (fases, orden topológico)
- [`docs/auth/`](docs/auth/) — autenticación, RBAC, middleware (los documentos del JWT son históricos)
- [`docs/deployment/`](docs/deployment/) — despliegue en Coolify, imágenes GHCR, variables, health checks y compose local
- [`docs/features/`](docs/features/) — planes de features (offline-mode, compras)

## Estado

Fase 1 pasos 1–3 implementados: schema del server, Decimal/UUIDv7/RLS y auth basada en memberships. Sin datos reales que migrar; el siguiente hito es validar instalación limpia con migraciones y seed sintético de dos organizaciones, seguido por regresión de aplicación y aislamiento entre tenants.

Ver [`docs/STATUS.md`](docs/STATUS.md) para el detalle y la deuda técnica conocida (Float→Decimal, cuid→UUID v7, RLS en Postgres).


## Inicialización con datos sintéticos

Ver [SEED-DESDE-CERO.md](docs/features/testing/SEED-DESDE-CERO.md): PostgreSQL 17 dedicado, migraciones existentes, seed transaccional con dos tenants y verificación repetible. El seed reemplaza datos de prueba y requiere `POS_SEED_ALLOW_RESET=1`; no se ejecuta automáticamente al iniciar la aplicación.

## Verificar un cambio en el worktree

`pnpm verificar` levanta la web (3101) y la API (3102) con una base de prueba sembrada y `pnpm verificar apagar <PID>` las apaga. Ver [VERIFICAR.md](docs/features/testing/VERIFICAR.md).

```bash
pnpm verificar                                  # levanta web y API con la semilla; imprime el PID
pnpm verificar apagar <PID>                     # las apaga
pnpm capturas <guion.mjs>                       # capturas de página completa (laptop 1366 px y celular 390 px) en evidencia/
pnpm capturas <guion.mjs> <commit-base>         # lo mismo en antes/ (commit base) y despues/ (esta rama), en secuencia
pnpm consulta "SELECT ..." --salida <archivo>   # consulta de solo lectura a la base local, guardada como texto
```

El guion de cada issue vive fuera del repo. Ver [EVIDENCIA.md](docs/features/testing/EVIDENCIA.md).
