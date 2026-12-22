# AGENTS.md

Multi-tenant POS system: Next.js 15 (App Router) + Prisma/PostgreSQL + Better Auth (email and password).
Detailed conventions live in `CLAUDE.md` and `.claude/agent-rules.md` — read those for patterns. This file is the short version of what agents get wrong.

## Commands

Package manager is **pnpm 10.7.1** (pinned in `package.json`). Do not use npm/yarn.

```bash
pnpm dev            # dev server (Turbopack)
pnpm lint           # ESLint (this project and packages/core)
pnpm build          # prisma generate + core build, then next build — this is also the typecheck
pnpm db:generate    # regenerate the Prisma client and recompile the core
```

- **The Prisma schema lives in `../pos-system-server/prisma/schema.prisma`** (the server owns it since Fase 1). Migrations run from `../pos-system-server/` (`pnpm db:migrate -- --name <change>`); the client is generated in `../packages/core` and this project consumes it from `@pos/core`.
- **The web imports `@pos/core` compiled (`dist/`)**: after editing `../packages/core`, run `pnpm db:generate` (or `pnpm dev`/`pnpm build`) before testing.
- Tests: `pnpm test` (`node --test` + esbuild with mocked Prisma/session; see `test/load-with-mocks.mjs`). CI runs them (and `pnpm test:images`) in their own step of `pr-ci.yml`. Verification = `pnpm lint` + `pnpm test` + `pnpm build` (build runs `tsc` via Next and fails on type errors).
- DB tests: `*.db.test.ts` files (`src/actions/*/`) run against a real PostgreSQL with `pnpm test:db` (`tsx --test`, no mocks; `pnpm test` does not pick them up). Use them for transactions, locks and concurrency. `DATABASE_URL` is the application role (`pos_app`, created with `../pos-system-server/scripts/db/rls-roles.sql`) and `DIRECT_URL` the superuser used for fixtures (`test/db-clients.ts`). They refuse to run unless `NODE_ENV=test` and `DATABASE_URL` points to `localhost`/`127.0.0.1`, and need a migrated and seeded database (they use the demo org and clean up their own rows). Local: a disposable `postgres:17` container, `pnpm --filter @pos/server db:deploy` from the root, `NODE_ENV=test POS_SEED_ALLOW_RESET=1 pnpm db:seed`, create the roles, then `NODE_ENV=test pnpm test:db` with the two URLs above (steps in `../docs/deployment/aislamiento-bd.md`). CI runs them after the seed step.
- The `postinstall` of `@pos/core` runs `prisma generate` against the server's schema and compiles the core, so a fresh `pnpm install` leaves it ready.

## Hard rules (zero tolerance, enforced in review)

1. **Never `any`, `@ts-ignore`, `@ts-expect-error`, or eslint-disable of type rules.** Use `unknown` + narrowing, or double assertion (`as unknown as T`). React Hook Form resolvers: `yupResolver(schema) as unknown as Resolver<FormData>`.
2. **Never invent Prisma fields.** Before touching any model, open `../pos-system-server/prisma/schema.prisma` and use only fields that exist there. If a field is missing, ask the user to add it to the schema first — do not "helpfully" add it in code.
3. **Icons come from `@tabler/icons-react`**, not `lucide-react` (lucide is only present because shadcn internals use it).

## Prisma gotchas

- Prisma 7.10.1 (exact: npm's `latest` is the 8 RC). Client generates to a **custom path**, never import `@prisma/client`: `@pos/core/prisma/client` on the server and `@pos/core/prisma/browser` in client components (enums and model types; it has no `Prisma.Decimal` type).
- The connection goes through `@prisma/adapter-pg`: build a client only with `createPrismaClient()` (`@pos/core/prisma-client`), which keeps the session in UTC (otherwise every date shifts). P2002/P2003 name the violated index with `violatedConstraint(error.meta)`; there is no `meta.target` anymore.
- The project is ESM (`"type": "module"`): no `require`; database tests import `test/request-headers.ts` first.
- The generated client is **committed to git** (`../packages/core/src/generated/prisma`). Expect diff churn after `prisma generate`; don't "fix" it by deleting files.
- Use the **shared instance**: `import { prisma } from '@/actions/utils'`. Never `new PrismaClient()`.
- `prisma.config.ts` (in `packages/core` and in the server) points to the schema; connection URLs live in the server's, not in `schema.prisma`.
- All entities are soft-deleted: always filter `isDeleted: false`, and delete via `update({ isDeleted: true, deletedAt: new Date() })`. Unique constraints include `deletedAt`.
- Almost every entity is tenant-scoped: always filter by `organizationId` from the session (`requireActor()`).
- PostgreSQL enforces it too (#26): `prisma` only sees the organization that `getActor()`/`requireActor()` set, so call the guard **directly in the action** (a wrapper that calls it after its own `await` leaves the caller without organization and every query returns nothing). `systemDb` (`@pos/core/db`) sees every organization and is only for auth and onboarding (`test/system-db-guard.test.mjs`). Only interactive `$transaction(async (tx) => …)`. A new tenant table needs its `tenant_isolation` policy and composite `(organization_id, x_id)` FKs. See `../docs/deployment/aislamiento-bd.md`.

## Architecture in 7 lines

- Server actions per entity in `src/actions/<entity>/`, returning `ActionResponse<T>` (`{ status, message, data }` from `@/interfaces`). **Every exported action calls `requireActor({ roles? })` from `@/lib/auth/actor`** (the web entry of the core's actor, which receives the request headers) and takes `organizationId`/`userId`/role from it — never from parameters, headers or the Zustand store; map errors with `actorErrorResponse(error)`. Validate inputs with Zod (whitelist, no spreading client objects). `test/actions-guard.test.mjs` enforces this for every module (no pending modules since #15). Roles (#74): OWNER (propietario, full access) and ADMIN (administrador, sales in its assigned store). An ADMIN only reads its store's sales (`scopedStoreId()` in `src/actions/common.schemas.ts`) and cannot sell or read sales without an assigned store; reports are OWNER only and require a date range. An owner never changes the role or e-mail of, deactivates or removes another owner (403, #193); a new action that touches membership or user status keeps that rule. Lists that grow (sales, purchases, stock movements, customers) read one page (`pageArgs()`/`take`), never the whole table; reports aggregate in the database (`groupBy`, or parameterized SQL in `src/actions/reports/report-sql.ts` for business-day buckets) — see `../docs/maintenance/rendimiento-listados-reportes.md`. Route handlers (`src/app/**/route.ts`) must check the session themselves (the middleware skips paths with an image extension); `test/route-handlers-guard.test.mjs` enforces it.
- Sensitive changes (roles, invitations, sale cancellation, manual stock, product prices, discounts, sessions) write to `audit_logs` with `audit(tx, actor, event, data)` from `@pos/core/audit`, in the same transaction (#27). A new sensitive action is classified in `pos-system-server/src/audit/bitacora-coverage.test.ts` and read in `audit-logs.db.test.ts`.
- Client data flow: TanStack Query hooks in `src/hooks/use<Entity>.ts` call the server actions and invalidate `queryKey: ['<entity>']`. A query that must stay up to date on its own spreads `...liveQuery('<kind>')` from `@/lib/refresh` as its last options (#229); never hand-write `refetchInterval` or the focus/reconnect flags.
- Auth is **Better Auth** (#19; the custom JWT is gone): configuration in `@pos/core` (`createAuth()`; options in `@pos/core/auth/options`, tested with the real handler over a memory adapter in `src/lib/auth/auth-flow.test.ts`), the only instance is the API's since #669 (ADR 0068): the web forwards `/api/*` to it (`src/app/api/[...path]/route.ts`, `src/lib/api/forward.ts`, env `API_INTERNAL_URL`), server code reads the session with the API's `get-session` (`src/lib/auth/api-session.ts`; db tests start a local one with `test/api-auth.ts`), the current user comes from `/api/v1/me` (`src/lib/api/current-user.ts`) and sign-out is `signOut()` of `src/lib/auth/session.ts`. Browser client `src/lib/auth/auth-client.ts`, same-origin through the forward. New calls to the API use `api` of `src/lib/api/client.ts`, `apiErrorMessage()` for the toast and `useIdempotentMutation` for money writes. Login and register call Better Auth from the browser (that is where its per-IP attempt limit applies); UI messages come from `src/lib/auth/auth-messages.ts` (one message for unknown account and wrong password). `src/middleware.ts` only checks that the session cookie exists; the dashboard/onboarding layouts redirect by membership and role. Server code gets identity from `getActor()`/`requireActor()`. Passwords: bcrypt in `accounts.password` (provider `credential`, `accountId` = user id); the user module (OWNER changes an ADMIN's password, never an owner's, #183) and the seed write that account. Organizations (#20): the Better Auth `organization` plugin over `organizations`/`memberships`/`invitations`; only `/organization/accept-invitation` is reachable over HTTP, invitations are created and revoked through `/api/v1/invitations` (OWNER, `src/hooks/useInvitations.ts`), and `getActor()` reads the session's `activeOrganizationId`.
- **Tenancy lives in `memberships`, not in `users`** (Fase 1 paso 3): `User` is a global identity (`name`, `email`); role/org/store come from the ACTIVE membership. Auth actions compose the legacy-shaped view (`user.organizationId`, `user.role`) that the Zustand store and UI consume — a user with no membership has **no role**: `getActor()` returns FORBIDDEN and the only thing it can do is create its own organization in onboarding (`requireOnboardingUser()`, where it becomes OWNER). Public registration creates only the user; administrators join only by invitation (#20): the OWNER copies the link `/invitacion/<id>` from Users and the invitee signs in or registers with that e-mail and accepts. One organization per account.
- Zustand store (`src/store/`) persists to **sessionStorage**, not localStorage.
- UI copy and toast messages are in **Spanish**; code and identifiers in English. Code has no comments (`pos/no-comments`, see `../docs/maintenance/comentarios.md`).
- Editable money fields are `<NumericFormat {...moneyInputProps}>` (`@/lib/money-input`): only "," opens decimals, so "25.000" is never read as 25. Its `value` is `moneyInputValue(x)`, so erasing leaves it empty (a plain `useState` that keeps `undefined` is the only exception, #263). Never `type="number"` for money (`test/money-input-guard.test.mjs`, #261).
- Feature pages follow `page.tsx` + `features/` subfolder (list, new/edit sheets, action component, data-table) — mirror an existing module (e.g. `src/app/dashboard/categories/`) when adding one.

## Environment

`.env` requires: `DATABASE_URL` (pooled), `DIRECT_URL` (migrations), `BETTER_AUTH_SECRET` (≥ 32 chars) and `BETTER_AUTH_URL` (public origin; both required in production, the server refuses to start without them), `HTTPS_ENABLED` (only `'true'`/`'false'` override the Secure cookie; unset = Better Auth decides), see `../docs/deployment/auth-better-auth.md`, `UPLOADS_DIR` (product images; persistent volume in production). Migrations are applied by the separate `migrate` image, never by the app entrypoint.

## Git workflow

Same flow as the root `CLAUDE.md`: `main` is the only long-lived branch (no `develop`, no `release`); short `<type>/<issue>-<topic>` branches off `main`, PRs target `main`, no feature flags until there are paying customers in production, versions as SemVer tags on `main`. **Commit messages use Conventional Commits** (`feat(scope): …`, `fix(scope): …`, etc.) — see the root `.opencode/skills/conventional-commits/` skill. (This supersedes the older short-imperative-sentence convention.)

## Reference docs (read when relevant)

- `CLAUDE.md` — full pattern catalog (actions, hooks, forms, sales flow)
- `.claude/agent-rules.md` — the strict typing/schema rules with examples
- `.claude/RECHARTS_CHARTS_TROUBLESHOOTING.md` — chart pitfalls (horizontal bars need `layout="vertical"`)
- Project documentation lives in the **parent repo** at `../docs/` (start with `../docs/STATUS.md`): `../docs/auth/` (auth, RBAC, middleware; JWT docs there are history), `../docs/deployment/` (Coolify, GHCR, local compose, product images), `../docs/features/`, `../docs/planning/`, `../docs/maintenance/`
