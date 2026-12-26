# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

Multi-tenant POS system being migrated (strangler-fig, incremental) from a Next.js monolith into 3 projects. This root is the git repo; `pos-system-client/` has no nested `.git`.

- `pos-system-client/` — Next.js 15 App Router, an interface that talks only to the API with `@pos/api-client` (since #680 it has no server actions, no server-side Prisma and no `DATABASE_URL`, `DIRECT_URL`, `S3_*` or `UPLOADS_DIR`). Has its own `CLAUDE.md` (full pattern catalog) and `AGENTS.md` (short list of what agents get wrong) — read those before working there.
- `pos-system-server/` — Express 5 + TypeScript, the HTTP layer of the API (#242): Better Auth on `/api/auth`, `GET /api/v1/me`, `GET /api/v1/me/access` (member with role, onboarding or blocked with its reason: where the web's layouts send a signed-in person, #680; the general limit is 1000 requests per minute per person, 300 per IP without a session), `GET` and `POST /api/v1/me/email-confirmation` (whether the owner still has to confirm the email for the Aviso de vencimientos, and resend the Better Auth link, 3 per hour, no `Idempotency-Key`; the link opens the web's public `/confirmar-correo`, #811), the public `GET` and `POST /api/v1/notice-unsubscribe` (the signed link of the Aviso de vencimientos email, no session and no `Idempotency-Key`: `GET` says which business, only `POST` and its button turn the notice off; it is also the one-click `List-Unsubscribe-Post`, #813), the public `POST /api/v1/email-events` (Resend's bounce and complaint webhook, Svix signature with `RESEND_WEBHOOK_SECRET`, no session and no `Idempotency-Key`: a permanent bounce, a complaint or a suppressed send of a POS email, tagged `app: pos`, stops that address; `GET /me/email-confirmation` says `stoppedBy` and its `POST` is also «Intentar otra vez», #816), `POST /api/v1/organizations` (alta de la organización con sus catálogos según el giro, para quien aún no tiene una, #357), `GET /api/v1/products` (`belowCost=true`, owner only: Precio bajo el costo, biggest loss per unit first; the owner also gets `lossPerUnit`, #657) with `POST`, `PATCH` and `DELETE /products/{id}` (product writes, owner only, #350, #639), `/payment-methods`, `/sellers`, `/stores`, `/cash-registers`, `/categories`, `/brands`, `/unit-measures` and `/customers` (cursor-paginated, #291, #295, #293, #294), `POST /customers` (any member, with `Idempotency-Key`) with the owner's `PATCH` and `DELETE /customers/{id}` (no key, #645), the owner's `GET /customers/{id}/statistics` and `/purchases` and the same pair on `/suppliers/{id}` (`@pos/core/customer-purchases` and `supplier-purchases`, shared with the web, #646), the owner's `POST` and `PATCH /{id}` on `/categories`, `/brands`, `/unit-measures`, `/payment-methods` and `/sellers` with `DELETE /unit-measures/{id}` and the owner's `DELETE /sellers/{id}` (a seller linked to an account is never deleted, #649) (catalogue writes, #348, no `Idempotency-Key`), the owner's `DELETE /categories/{id}`, `/brands/{id}` and `/payment-methods/{id}` (#651), `/shifts` and `/shifts/{id}/report` (historial and close report, #309), `/shifts/current` (with the last seller and the movements of the shift, #672), `/shifts/options` and `POST /shifts` (#305, the first write: writes require an `Idempotency-Key`, except the owner's writes of spec #340 — products, catalogues, stores, cajas, suppliers, business config and the image upload — ADR 0003), `/shifts/current/summary` and `POST /shifts/{id}/movements` (retiros e ingresos, #306), `POST /shifts/{id}/count` and `/close` (blind close, #307), `/shifts/unclosed` and `POST /shifts/{id}/force-close` (cierre forzado, owner only, #308), `POST /sales` (crear venta, #325; with `approveWithoutStock` the owner sells short of stock, #328), `GET /sales` and `/sales/{id}` (list and detail, #322; search, customer and amount filters for the web, #671), `POST /sales/{id}/cancel` (anular, #324), `POST /sales/{id}/payments` with `PATCH` and `DELETE` on `/{paymentId}` (abonos) and `GET /customers/{id}/balance` (saldo por cobrar, #323), `/pending-sales` with `POST`, `GET /{id}` and `POST /{id}/withdraw` (venta pendiente de aprobación, #326) and `GET /pending-sales/count` with `POST /{id}/approve` and `/reject` (bandeja Ventas por aprobar, owner only, #327), `POST`, `PATCH` and `DELETE` on `/stores` (with its Caja principal; a store with sales is never deleted) and `/cash-registers` (never deleted), `GET`, `POST`, `PATCH` and `DELETE` on `/suppliers` (the owner's; a supplier with purchases is never deleted, #653), and `/business-config` (owner writes; no `Idempotency-Key`, #349), `/purchases` with `GET /{id}`, `POST`, `POST /{id}/receive` (both with `Idempotency-Key`; the receipt answers `belowCost`, the products of that purchase left with Precio bajo el costo, #659) and `/{id}/cancel` (compras, owner only; only a pending one is received or cancelled, #353), `POST` and `DELETE /purchases/{id}/payment-plan` (plan de pagos: only the rule is stored, the core computes the cuotas and what is overdue in Colombia days; lists filter `overdue=true`, no `Idempotency-Key`, #765), `POST /purchases/{id}/payments` (pagos a proveedor with `Idempotency-Key`, no caja ni turno; the purchases carry `paid`, `balance` and `paymentStatus`, #763), `PATCH` and `DELETE /purchases/{id}/payments/{paymentId}` (edit and soft-delete a payment, no `Idempotency-Key`, #764), `POST /opening-balances` with `PATCH` and `DELETE /{id}` (saldo inicial: a received purchase with no products, `kind` `OPENING_BALANCE`, paid and planned through `/purchases/{id}`; `Idempotency-Key` only on create) and `POST` and `DELETE /purchases/{id}/still-owed` (Todavía la debo on a compra Sin datos de pago, #767), `POST /purchases/{id}/discounts` with `PATCH` and `DELETE /{discountId}` (rebajas del proveedor: they lower the saldo but are not payments; `Idempotency-Key` only on create, #770), `POST /payment-receipts` with `POST /purchases/{id}/payments/{paymentId}/receipts` and `DELETE /{receiptId}` (soporte de pago: up to 3 private photos per payment, owner only, the payment first and the photo after; `GET /payment-receipts/{id}` serves one only to an owner session with `private, no-store`, and `/me` says `features.paymentReceipts`, #824, ADR 0072), `/loans` with `GET`, `POST` (with `Idempotency-Key`), `GET /lenders` and `GET`, `PATCH` and `DELETE /{id}` (préstamos del negocio, owner only, no caja ni turno; the capital pendiente is computed in `@pos/core/loan-figures`, #828, ADR 0073), `/expenses` with `POST` (gastos with `Idempotency-Key`, no caja ni turno), `PATCH` and `DELETE /{id}` (edit and soft-delete, no `Idempotency-Key`, #574) and `/expense-categories` with `GET` (#579) and `POST`, `PATCH /{id}` and `DELETE /{id}` (owner only, no `Idempotency-Key`, #576), `/stock-movements` with `GET /{id}` (origin and whether it can be deleted, #640), `POST /entries`, `/exits`, `/adjustments` and `DELETE /{id}` (Entrada, Salida y Ajuste with `Idempotency-Key`, deleting only the last movement of a product; owner only, #352), RFC 9457 errors, OpenAPI contract at `/api/v1/openapi.json` and `/api/v1/docs` (#243), `GET /assistant-connections` with `DELETE /{id}` (asistentes conectados, #336), `GET /audit-logs` (owner only, filters by event, person and date, #358), `GET /reports/sales/detailed`, `/by-product`, `/by-category`, `/by-payment-method` and `/by-seller` (the five sales reports, owner only, JSON in COP with Bogotá days; the queries live in `@pos/core/report-queries`, #359), `GET /reports/financial/cash-flow`, `/profit-loss` and `/profitability` with `GET /reports/inventory/stock-status`, `/valuation`, `/rotation` and `/movements` (financial and inventory reports, owner only, #360), `GET /reports/customers/summary`, `/top`, `/segments`, `/retention`, `/activity` and `/cohorts` (the six customer reports, owner only, #361), `POST /reports/exports` (records a report's Excel export in the Bitácora before the client builds the file, owner only, #601), `GET /dashboard/kpis`, `/sales-by-period`, `/top-products`, `/cash-status` and `/stock-alerts` (any member, an administrator only its store; `@pos/core/dashboard`, #362), `/users` with `GET /{id}`, `PATCH /{id}`, `POST /{id}/password`, `DELETE /{id}` and `POST /{id}/restore` (usuarios y membresías, owner only, no `Idempotency-Key`, #355), `GET` and `POST /invitations` with `DELETE /{id}` (invitaciones de administradores, owner only, no `Idempotency-Key`, #356), `POST /images` (owner only) and the public `GET /images/{key}` (product images in OCI Object Storage through the core's `ImageStorage` port, #347, ADR 0005), and the assistant over MCP (#332): OAuth 2.1 authorization server (`@better-auth/mcp`, CIMD, pages under `/api/oauth/*`) and `/mcp` with `estado_turno` and the read tools `buscar_productos`, `productos_por_agotarse`, `buscar_clientes`, `detalle_cliente` and `ventas_de_hoy` (#333), `alertas_stock` and the owner's `resumen_ventas` and `compras_pendientes` (#364); with Operar, `preparar_venta`, `preparar_abono`, `preparar_apertura`, `preparar_ingreso`, `preparar_retiro` and `confirmar` (two steps with a signed key, #334, ADR 0004); `ventas_por_aprobar` and the owner's `preparar_aprobacion` (#335) and `preparar_recepcion` (receive a pending compra, answering the products left with Precio bajo el costo, #727). Business rules go in `packages/core`, not here. See its `README.md`.
- `pos-system-app/` — Expo SDK 58 + expo-router, run as a development build. Sign-in against the API (#248) and six tabs: Inicio, the first screen (today's ventas against yesterday and the alertas de stock, which open the product; the owner picks the store, #363), Productos (list with search, #291; the owner filters by Precio bajo el costo and sees the mark in the list and the detail, and the card in Inicio, #661; the owner creates a product, #638, edits the price and the photo from the detail, #351, deactivates, reactivates or deletes it there and filters the list by estado, #639, records an Entrada, a Salida or an Ajuste there and receives the compras pendientes, #354; the owner also lists every compra from Más, creates one and cancels a pending one, #644, and sees in its detail the pagos (anticipos if pending), rebajas, saldo, vencido and cuotas, registers, edits and deletes payments, anticipos and rebajas, attaches up to 3 photos of the signed receipt to a payment, an anticipo or a saldo inicial (camera or gallery, retried alone if it fails, shown with zoom and removed with a confirmation, #826; also when receiving a compra with a payment and in a split payment, #827) and defines, changes or removes the plan; a write that got no answer keeps its attempt (`InDoubt`); the list marks Pagada, Con saldo, Vencida and Sin datos de pago, #775; «Cuentas por pagar» in Más, owner only: the total, lo vencido and the next 7 days, the suppliers with a saldo, each supplier's ficha and «Registrar pago» with «Así se reparte» (a payment split between its compras, confirmed again if the split changed on saving) and the Excel shared from the phone's menu, #777; the owner's Inicio shows its card with lo vencido and the next 7 days, which opens it, #779), Vender (cart, paid or a crédito, #325; the list of sales and their detail, #322; anular from the detail, #324; abonos on a venta a crédito, #323; an administrator short of stock sends the sale for approval and withdraws it, #326; the owner approves or rejects it in Ventas por aprobar, #327; the owner's own sale short of stock is approved in a popup, #328), Clientes (list with search and detail, #294, with the saldo por cobrar, #323; create, and the owner edits, deactivates, reactivates, deletes and filters by estado, #645, and sees the purchase statistics and recent purchases, #646), Turno (current shift and opening, #305; summary, retiros and ingresos, #306; shift history and close report, #309; blind close, #307; the owner's cierre forzado, #308), Equipo, for the owner (the Usuarios tab: role, store and state; edit, deactivate, reactivate, change an administrator's password and delete, #647; the Vendedores tab: create, edit, deactivate and delete sellers, #649; in Usuarios, the pending invitations with copy link and revoke, and inviting an administrator, whose link is copied or shared, #648), and Perfil (who am I, sign-out, the connected assistants, #336, for the owner the «Avisos» switch of the Aviso de vencimientos and its reminder to confirm the email, also in Inicio, #815, and the red notice of an email that bounces with «Intentar otra vez», #816, and, for the owner, the stock movements with their filters, detail and deletion of the last one, #640, registering entradas, salidas and ajustes, #641, the Bitácora with its filters and detail, #603, Configuración with the stores, #650, the suppliers with their detail, statistics and recent purchases, #653, the categorías, marcas, unidades and métodos de pago, #651, «Préstamos» (register, see, edit and delete a loan with no plan, #839), and the cajas, #652 (the only section an administrator sees, read only), and the five sales, four inventory, three financial and three customer reports with their Excel, #632, #634, #633 and #635). Has its own `AGENTS.md`.
- `packages/core/` — shared core (#241, ADR 0002): generated Prisma client, data access isolated by organization, Better Auth config and the actor. Compiled to `dist/`; no Next or Express. See its `README.md`.
- `packages/dto-types/` — public types and `openapi.json`, generated from the API contract (#243): never edit them; run `pnpm --filter @pos/server contract:generate`. `packages/api-client/` — typed client over those types; its `src/` is written by hand.

**Start every session by reading `docs/STATUS.md`** — the single source of truth for project state, migration phase, known tech debt, and the next step. When finished work changes project state, update `docs/STATUS.md` in the same commit.

## Workspace layout quirk

`pnpm-workspace.yaml` covers `pos-system-client`, `pos-system-server`, `pos-system-app` and `packages/*`, with a single `pnpm-lock.yaml` at the root (#240): one `pnpm install` from anywhere in the repo installs everything, and the `postinstall` of `@pos/core` generates the Prisma client and compiles the core. pnpm settings that apply to dependencies (`overrides`, `onlyBuiltDependencies`) only work at the root; never add a lockfile, `pnpm-workspace.yaml` or `.npmrc` inside a member. Run each member's scripts from inside it (or with `pnpm --filter <name>` from the root).

## Commands

### Root
```bash
pnpm lint                  # scripts/ and @pos/api-client
pnpm lint:comments         # comment bases vs origin/main, as the CI does
pnpm lint:comments:prune   # lower the bases after deleting comments
pnpm test:lint             # tests of the comment rule
pnpm verificar             # web (3101) and API (3102) of this worktree on a throwaway seeded PostgreSQL; `pnpm verificar apagar <PID>` stops it
pnpm capturas <guion> [<commit-base>]   # full-page screenshots, laptop and phone; with a base commit, antes/ and despues/ one after the other
pnpm consulta "SELECT ..." --salida <file>  # read-only query to the local database of pnpm verificar
```

Package manager is **pnpm** everywhere (client pins 10.7.1). Node 24 LTS, fijado en
`.nvmrc` (CI lo lee de ahí; las imágenes usan `node:24-bookworm-slim`). Do not use
npm/yarn. Sin Corepack: instala pnpm con `npm install --global pnpm@10.7.1`.
Prisma va en la versión exacta 7.10.1 (`latest` en npm es la 8 RC).

### pos-system-client (Next.js)
```bash
pnpm dev            # dev server (Turbopack)
pnpm lint           # ESLint (client and packages/core)
pnpm build          # core build (tsc, no prisma generate), then next build — this is also the typecheck
pnpm db:seed        # idempotent Prisma seed (tsx prisma/seed.ts)
```
Client unit/contract tests use `node --test` (`pnpm test`); CI runs them in their own step. Verification = `pnpm lint` + `pnpm test` + `pnpm build`.

### pos-system-client E2E (Playwright)
Runs against the local docker stack (does not start a webServer itself):
```bash
# from repo root: cp .env.example .env and export NODE_VERSION=$(cat .nvmrc), then
docker compose up --build          # db :5432, server :3001, client :3000
# from pos-system-client/
pnpm test:e2e                      # full suite (globalSetup waits for stack + reseeds)
pnpm test:e2e -- e2e/auth.spec.ts  # single spec file
pnpm test:e2e:ui / :debug / :report
# E2E_SKIP_SEED=1 skips the reseed when iterating; E2E_BASE_URL overrides :3000
```
See `docs/features/testing/RUNBOOK.md` for troubleshooting and seeded credentials.

### pos-system-server (Express)
```bash
pnpm dev            # tsx watch src/server.ts
pnpm test           # vitest run (single test: pnpm test -- src/path/file.test.ts)
pnpm test:db        # supertest on a throwaway PostgreSQL (*.db.test.ts, see its README)
pnpm test:watch
pnpm typecheck      # tsc --noEmit
pnpm lint / pnpm build / pnpm start
pnpm contract:generate   # regenerate openapi.json and the types of @pos/dto-types
pnpm db:migrate -- --name <change>   # prisma migrate dev — the SERVER owns prisma/schema.prisma since Fase 1
pnpm db:deploy      # prisma migrate deploy
```

### pos-system-app (Expo)
```bash
pnpm start          # expo start (also: android / ios build the development build locally; no web: expo-secure-store)
pnpm typecheck      # tsc --noEmit (CI)
pnpm lint           # eslint . (CI)
pnpm test           # vitest (logic) + Jest with React Native Testing Library (screens) (CI)
```

### Local full stack
`docker compose up --build` from the root starts Postgres 17 + a one-shot `migrate` service + server + client. **No app applies migrations**: the `migrate` service runs `prisma migrate deploy` with the migrator role and `server`/`client` wait for it to finish. Both images build with the repo root as docker context (the client needs `pos-system-server/prisma/`, the server the root lockfile), run as the non-root `node` user and ship health checks (`/api/health` + `/api/ready` on the client, `/api/v1/health` + `/api/v1/ready` on the server). See `docs/deployment/docker-produccion.md`. The mobile app has no image: it runs outside Docker (`pos-system-app/README.md`). `app-apk.yml` builds its test APK with Gradle and publishes it in the `app-preview` Release (#290); never build it on the VPS.

### Publicar y desplegar
Only GitHub Actions builds images: merging into `main` makes `build-push.yml` publish `linux/arm64` images (client, server, migrate) to GHCR with the commit SHA and `latest`. Deploying is manual and approved: `gh workflow run build-push.yml -f deploy=true`, then approve the `production` environment (the job calls the Coolify webhook with repo secrets). Never build images or run `docker compose` in production. See `docs/deployment/estrategia-despliegue.md`.

## Hard rules (enforced in review, apply to all projects)

1. **Strict TypeScript, zero tolerance**: never `any`, `@ts-ignore`, `@ts-expect-error`, or eslint-disable of type rules. Use `unknown` + narrowing or double assertion (`as unknown as T`).
2. **Never invent Prisma fields.** Before touching any model, read `pos-system-server/prisma/schema.prisma` (the server owns the schema since Fase 1; the client is generated into `packages/core/src/generated/prisma` and consumed from `@pos/core`) and use only fields that exist. If a field is missing, ask the user to add it to the schema — do not add it in code.
3. **UI copy, toasts, and docs are in Spanish; code and identifiers in English.**
4. Client icons come from `@tabler/icons-react`, not `lucide-react`.
5. **Code has no comments** (#425): the lint rule `pos/no-comments` rejects every new one, also in tests, scripts and config files. A decision goes in an ADR (`docs/adr/`), an excuse for something half done goes in an issue, anything else is deleted. Only tool directives pass, and `eslint-disable` must name its rule. Existing comments are counted in each `eslint-suppressions.json`, which only goes down: after deleting comments run `pnpm lint:comments:prune` from the root; never raise a base or resolve its conflicts by hand. To clean a folder, use the `/delete-comment` skill. See `docs/maintenance/comentarios.md`.
6. **Decisions live in ADRs.** Before changing code, read the ADRs of its zone in `docs/adr/README.md` (the index by zone, #426): the code never points to them.

**Dependencies**: there is no Dependabot version-update config; don't add one. They are bumped after the CTO's review when a large spec closes — rules in `docs/maintenance/dependencias.md`.

## Client architecture (details in `pos-system-client/CLAUDE.md`)

- The web has **no server actions and no database access** (#680, ADR 0002): every read and write goes through the API with `@pos/api-client` (`src/lib/api/`); identity, roles, tenant and the Bitácora are the API's. A guard test (`test/actions-guard.test.mjs`, ADR 0057) fails if a `'use server'`, a server-side Prisma import or `DATABASE_URL`, `DIRECT_URL`, `S3_*` or `UPLOADS_DIR` appears in the web. A missing endpoint or filter is created in `packages/core` and the API, with permissions, OpenAPI contract and Bitácora.
- Prisma client generates to a custom path (`packages/core/src/generated/prisma`, **committed to git**): the web imports only types and enums from `@pos/core/prisma/browser`, never `@prisma/client` or the server-side client; the API builds clients only with `createPrismaClient()` (`@pos/core/prisma-client`).
- Better Auth (#19, replaced the custom JWT): config in `packages/core/src/adapters/auth/` (`createAuth()`); since #669 the only instance is the API's (ADR 0068). The web forwards `/api/*` to the API (`src/app/api/[...path]/route.ts`, `API_INTERNAL_URL`), its browser client `src/lib/auth/auth-client.ts` goes through that forward, server layouts ask `GET /api/v1/me/access` (`src/lib/api/access.ts`), and the session's `channel` (WEB/APP, set by the API at sign-in) is the actor's channel. The current user comes from `/api/v1/me` (`src/lib/api/current-user.ts`). A 429 from the API never sends the person to login: the web shows the wait notice and retries. Sessions live in the DB (logout or deleting the row revokes them), sign-in is limited per IP. `src/middleware.ts` only checks that the session cookie exists. RBAC roles: OWNER (propietario), ADMIN (administrador, bound to one store) — stored on `memberships`. Administrators join only by owner invitation (#20).
- Multi-tenant + soft delete (in the API/core): almost every query filters `organizationId` and `isDeleted: false`; deletes are `update({ isDeleted: true, deletedAt: new Date() })`. PostgreSQL enforces the organization too (#26, `docs/deployment/aislamiento-bd.md`): the API connects as `pos_app` under RLS.
- Client data flow: TanStack Query hooks in `src/hooks/use<Entity>.ts` call the API wrappers of `src/lib/api/`; Zustand store persists to sessionStorage.
- Feature pages follow `page.tsx` + `features/` subfolder — mirror an existing module (e.g. `src/app/dashboard/categories/`).

## Docs and conventions

- All documentation lives in `docs/` (in Spanish). New docs go in the matching category folder (`auth/`, `deployment/`, `features/<name>/`, `maintenance/`, `planning/`) and must be added to the `docs/README.md` index in the same commit.
- Auth target schema (source of truth for Fase 1/2 auth work): `docs/auth/AUTH_TARGET_SCHEMA.md`. Migration plan: `docs/planning/migracion-3-proyectos.md`.
- Project-specific skills live in `.opencode/skills/` (source of truth, shared with opencode): `postgresql-table-design` (tenant/soft-delete/migration targets), `node-clean-architecture` (server spine), `node-best-practices`, `react-best-practices`, `react-native-expo`, `frontend-design`, `interface-design`, `conventional-commits`. Each has a thin wrapper in `.claude/skills/` so Claude Code can invoke them — edit the `.opencode` originals, not the wrappers. `delete-comment` (#426) lives only in `.claude/skills/`.
- Playwright test tooling: the `playwright-test` MCP server is configured in `.mcp.json`, and three subagents in `.claude/agents/` use it — `playwright-test-planner` (explore the app, save a plan to `specs/`), `playwright-test-generator` (generate a spec from a plan by executing steps live), `playwright-test-healer` (run/debug/fix failing tests). Prefer these subagents over calling the `mcp__playwright-test__*` tools directly. The docker stack must be up first.
- **Commits use Conventional Commits** (`feat(scope): …`) with scopes per project — see `.opencode/skills/conventional-commits/`. CI rejects commit lines over 72 characters (`docs/maintenance/commits.md`). Branches: `main` (prod) is the only long-lived branch — no `develop`, no `release`. Each task gets a short branch off `origin/main` named `<type>/<issue>-<topic>` (`feature/`, `fix/`, `hotfix/`, `chore/`, `docs/`) and returns to `main` by PR (merge commit). No feature flags until there are paying customers in production: new features go live without one. Versions are SemVer tags on `main`.
- Keep `AGENTS.md` (root and per-project) current when structure or conventions change.

## Agent skills

### Issue tracker

GitHub Issues de EliabLM/pos-system (con `gh`), siguiendo las etiquetas del equipo. See `docs/agents/issue-tracker.md`.

### Triage labels

Las cinco por defecto (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), además de las del equipo. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` en la raíz + `docs/adr/`. See `docs/agents/domain.md`.
