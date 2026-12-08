# AGENTS.md

`pos-system-app` — the POS mobile app, **React Native + Expo (SDK 58, expo-router)**.

- This is a pnpm workspace project. Run commands from here, never from the parent root.
- **Read the root `../AGENTS.md` first** for the monorepo map, then `../docs/STATUS.md` for project state and next step.
- **Load the `react-native-expo` skill** (`.opencode/skills/react-native-expo/`) before writing any feature code — it encodes the project's Expo conventions (dev builds vs Expo Go, offline persistence, barcode scanning, sync discipline).
- **Expo SDK 58 is current** — the API surface changes between SDKs. When in doubt about an API, check the versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing code.
- Verify with `pnpm typecheck`, `pnpm lint` and `pnpm test` (all run in CI; vitest in Node, native modules stubbed in `test/stubs/`). Build the shared packages first. Runs as a development build (`expo-dev-client`), see `README.md`.
- Strict TypeScript (`tsconfig.json` extends `expo/tsconfig.base` + `strict: true`). No `any`/`@ts-ignore` — project-wide policy.
- UI copy in Spanish; code/identifiers in English. Design tokens shared with the web client (target: `packages/design-tokens`).
- `src/app/` is the expo-router directory (file-based routes). Path alias `@/*` → `./src/*`.
- The API lives in `../pos-system-server/`. Call it with `@pos/api-client` (types from `@pos/dto-types`), through the client of `src/features/session/` so a 401 signs out. Server data goes through TanStack Query.
- Current state: sign-in, "who am I" and sign-out (#248). No business features yet. Colors of the web in `src/ui/theme.ts`.
