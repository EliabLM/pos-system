import { defineConfig } from 'prisma/config';

// The server owns the schema and the migrations; this package only generates the
// client (into src/generated/prisma) for every consumer of the core.
export default defineConfig({
  schema: '../../pos-system-server/prisma/schema.prisma',
  // `prisma db seed`: the demo data of disposable databases lives in the web.
  migrations: { seed: 'pnpm --filter pos-system-client db:seed' },
});
