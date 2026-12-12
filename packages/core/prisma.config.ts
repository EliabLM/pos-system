import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: '../../pos-system-server/prisma/schema.prisma',
  migrations: { seed: 'pnpm --filter pos-system-client db:seed' },
});
