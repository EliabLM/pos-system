# AGENTS.md

Multi-tenant POS web: Next.js 15 (App Router) that talks only to the API (`../pos-system-server`) with `@pos/api-client`. It has **no access to the database**: no server actions, no server-side Prisma, no `DATABASE_URL`, `DIRECT_URL`, `S3_*` or `UPLOADS_DIR` (#680, ADR 0002). The guard test `test/actions-guard.test.mjs` fails if a `'use server'`, a server-side Prisma import or one of those variables shows up in `src` (ADR 0057).
Detailed conventions live in `CLAUDE.md` and `.claude/agent-rules.md` — read those for patterns. This file is the short version of what agents get wrong.

## Commands

Package manager is **pnpm 10.7.1** (pinned in `package.json`). Do not use npm/yarn.

```bash
pnpm dev            # dev server (Turbopack)
pnpm lint           # ESLint (this project and packages/core)
pnpm build          # core build (tsc only, no prisma generate), then next build — this is also the typecheck
pnpm test           # node --test and tsx --test, no database
```

- **The Prisma schema lives in `../pos-system-server/prisma/schema.prisma`** (the server owns it). The web never queries it: from `@pos/core` it imports types, enums (`@pos/core/prisma/browser`) and pure functions only. Never import `@prisma/client`, `@pos/core/db`, `@pos/core/prisma/client` or `@pos/core/prisma-client` in `src`.
- **The web imports `@pos/core` compiled (`dist/`)**: after editing `../packages/core`, run `pnpm --filter @pos/core build` (or `pnpm dev`/`pnpm build`) before testing. If the schema changes, `pnpm db:generate` of `@pos/core` regenerates the client (the web image never does).
- Tests: `pnpm test` (`node --test` + esbuild with mocks, see `test/load-with-mocks.mjs`, and `tsx --test`). CI runs them in their own step of `pr-ci.yml`. Verification = `pnpm lint` + `pnpm test` + `pnpm build`. There are no database tests in the web: what the API does is tested in `pos-system-server` (`pnpm test:db`).
- E2E (`pnpm test:e2e`) run against the web with the forward and the real API; the specs and the seed (`prisma/`) use the database directly as test tooling, never the app.

## Hard rules (zero tolerance, enforced in review)

1. **Never `any`, `@ts-ignore`, `@ts-expect-error`, or eslint-disable of type rules.** Use `unknown` + narrowing, or double assertion (`as unknown as T`). React Hook Form resolvers: `yupResolver(schema) as unknown as Resolver<FormData>`.
2. **Never invent Prisma fields.** Before touching any model, open `../pos-system-server/prisma/schema.prisma` and use only fields that exist there. If a field is missing, ask the user to add it to the schema first — do not "helpfully" add it in code.
3. **Icons come from `@tabler/icons-react`**, not `lucide-react` (lucide is only present because shadcn internals use it).

## Architecture

- **Every read and write goes through the API.** Wrappers per module in `src/lib/api/` (`catalog.ts`, `sales.ts`, `shifts.ts`, `team.ts`, ...) use `api` of `src/lib/api/client.ts` (same-origin; the forward `src/app/api/[...path]/route.ts` sends `/api/*` to `API_INTERNAL_URL`), `callApi()`/`apiErrorMessage()` for the Spanish notice (RFC 9457 `detail`) and `useIdempotentMutation` + `IdempotencyKeys` for money writes. The API checks roles (403 to the administrator where the web does not allow) and audits (Bitácora, channel Web from the session). A missing endpoint or filter is created in the core and the API, with its permissions, OpenAPI contract (`pnpm --filter @pos/server contract:generate`), Bitácora (ADR 0065) and a line in `bitacora-coverage`.
- Client data flow: TanStack Query hooks in `src/hooks/use<Entity>.ts` call those wrappers and invalidate `queryKey: ['<entity>']`. A query that must stay up to date on its own spreads `...liveQuery('<kind>')` from `@/lib/refresh` as its last options (#229); never hand-write `refetchInterval` or the focus/reconnect flags.
- **Who is signed in.** The only Better Auth is the API's (ADR 0068). Browser client `src/lib/auth/auth-client.ts`, same-origin through the forward; sign-out is `signOut()` of `src/lib/auth/session.ts`; the current user is `/api/v1/me` (`src/lib/api/current-user.ts`, `waitForCurrentUser` waits and retries on a 429). Server layouts and `app/page.tsx` ask `GET /api/v1/me/access` (`src/lib/api/access.ts`, `currentAccess(await headers())`): member (role), onboarding, blocked (with reason) or no session. **A 401 sends to `/auth/login`; a 429 never does** — it shows `RateLimitedNotice` and retries (the API allows 1000 requests per minute per person, ADR 0034). `src/middleware.ts` only checks that the session cookie exists. Route handlers (`src/app/**/route.ts`) are the forward and the two status routes (`test/route-handlers-guard.test.mjs`); `/api/ready` asks the API's readiness.
- **Tenancy lives in `memberships`, not in `users`**: a user with no membership has no role and only creates its own organization in onboarding (it becomes OWNER). Administrators join only by invitation (`/invitacion/<id>`). One organization per account. Roles (#74): OWNER (propietario) and ADMIN (administrador, sales in its assigned store).
- Zustand store (`src/store/`) persists to **sessionStorage**, not localStorage.
- UI copy and toast messages are in **Spanish**; code and identifiers in English. Code has no comments (`pos/no-comments`, see `../docs/maintenance/comentarios.md`).
- Editable money fields are `<NumericFormat {...moneyInputProps}>` (`@/lib/money-input`): only "," opens decimals, so "25.000" is never read as 25. Its `value` is `moneyInputValue(x)`, so erasing leaves it empty (a plain `useState` that keeps `undefined` is the only exception, #263). Never `type="number"` for money (`test/money-input-guard.test.mjs`, #261).
- Feature pages follow `page.tsx` + `features/` subfolder (list, new/edit sheets, action component, data-table) — mirror an existing module (e.g. `src/app/dashboard/categories/`) when adding one.

## Environment

The web container needs only `API_INTERNAL_URL` (internal address of the API, e.g. `http://server:3001`; required in production), plus `PORT` and `HOSTNAME`. The database, Better Auth secrets, the bucket and the images volume belong to the API. Migrations are applied by the separate `migrate` image, never by an app entrypoint.

## Git workflow

Same flow as the root `CLAUDE.md`: `main` is the only long-lived branch (no `develop`, no `release`); short `<type>/<issue>-<topic>` branches off `main`, PRs target `main`, no feature flags until there are paying customers in production, versions as SemVer tags on `main`. **Commit messages use Conventional Commits** (`feat(scope): …`, `fix(scope): …`, etc.) — see the root `.opencode/skills/conventional-commits/` skill. (This supersedes the older short-imperative-sentence convention.)

## Reference docs (read when relevant)

- `CLAUDE.md` — full pattern catalog (actions, hooks, forms, sales flow)
- `.claude/agent-rules.md` — the strict typing/schema rules with examples
- `.claude/RECHARTS_CHARTS_TROUBLESHOOTING.md` — chart pitfalls (horizontal bars need `layout="vertical"`)
- Project documentation lives in the **parent repo** at `../docs/` (start with `../docs/STATUS.md`): `../docs/auth/` (auth, RBAC, middleware; JWT docs there are history), `../docs/deployment/` (Coolify, GHCR, local compose, product images), `../docs/features/`, `../docs/planning/`, `../docs/maintenance/`
