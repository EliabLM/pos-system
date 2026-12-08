import { defineConfig } from 'prisma/config';

// The server owns the schema and the migrations; this project only generates the
// client (into src/generated/prisma) and seeds disposable databases.
export default defineConfig({
  schema: '../pos-system-server/prisma/schema.prisma',
  migrations: { seed: 'tsx prisma/seed.ts' },
});
