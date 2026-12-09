# AGENTS.md

`pos-system-app` — the POS mobile app, **React Native + Expo (SDK 58, expo-router)**.

- This is a pnpm workspace project. Run commands from here, never from the parent root.
- **Read the root `../AGENTS.md` first** for the monorepo map, then `../docs/STATUS.md` for project state and next step.
- **Load the `react-native-expo` skill** (`.opencode/skills/react-native-expo/`) before writing any feature code — it encodes the project's Expo conventions (dev builds vs Expo Go, offline persistence, barcode scanning, sync discipline).
- **Expo SDK 58 is current** — the API surface changes between SDKs. When in doubt about an API, check the versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing code.
- Verify with `pnpm typecheck`, `pnpm lint` and `pnpm test` (all run in CI). `pnpm test` runs vitest for logic (`*.test.ts`, Node, native modules stubbed in `test/stubs/`) and Jest + React Native Testing Library for screens (`*.test.tsx`, real routes with `renderRouter`, the fake API of `test/stubs/fake-api.ts`; RNTL 14 is async: `await` every `render`/`fireEvent`). Build the shared packages first. Runs as a development build (`expo-dev-client`), see `README.md`.
- Strict TypeScript (`tsconfig.json` extends `expo/tsconfig.base` + `strict: true`). No `any`/`@ts-ignore` — project-wide policy.
- UI copy in Spanish; code/identifiers in English. Design tokens shared with the web client (target: `packages/design-tokens`).
- `src/app/` is the expo-router directory (file-based routes). Path alias `@/*` → `./src/*`.
- The API lives in `../pos-system-server/`. Call it with `@pos/api-client` (types from `@pos/dto-types`), through the client of `src/features/session/` so a 401 signs out. Server data goes through TanStack Query.
- Current state: sign-in (#248) and four tabs in `src/app/(tabs)/`: Productos (`src/features/products/`, paginated list with search, #291, filters by category and brand in `filter-picker.tsx`, #293, and the detail screen `src/app/products/[id].tsx`, #292, a stack screen over the tabs), Clientes (`src/features/customers/`, the same list with search, and the detail screen `src/app/customers/[id].tsx`, #294), Turno (`src/features/shift/`, the open shift or the opening, #305) and Perfil (who am I and sign-out). Screens live in `src/features/<feature>/`; route files only re-export them. Colors of the web in `src/ui/theme.ts`.
- A list screen: `useInfiniteQuery` over `api` of `app-session` (cursor in `pageInfo.nextCursor`), `placeholderData: keepPreviousData` while searching, offline message with «Reintentar» when there is no data, and the error with «Reintentar» above the list when a refresh or the next page fails with data already loaded. Mirror `src/features/products/` (or `customers/`, its smaller copy).
- A write to the API goes through `useIdempotentMutation()` (`src/features/session/idempotent-mutation.ts`, ADR 0003): it sends an `Idempotency-Key` per attempt and keeps it on retries while the API has not answered. Without connection the screen says so and offers «Reintentar»; nothing is saved on the phone.
