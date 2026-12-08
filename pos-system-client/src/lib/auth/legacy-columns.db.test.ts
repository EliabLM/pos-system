import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createPrismaClient } from '@pos/core/prisma-client';

/**
 * #69, point 3: the columns of the custom JWT, of the per-account lockout and
 * the old password copy are gone, and the lookups they were indexed with keep an
 * index. Runs against the migrated throwaway database (`pnpm test:db`).
 */
const db = createPrismaClient();

after(() => db.$disconnect());

test('la base ya no tiene las columnas legadas ni el tipo verification_type', async () => {
  const columns = await db.$queryRaw<{ name: string }[]>`
    SELECT table_name || '.' || column_name AS name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND (table_name, column_name) IN (
        ('sessions', 'token_hash'), ('sessions', 'refresh_token_hash'), ('sessions', 'rotated_from'),
        ('sessions', 'is_active'), ('sessions', 'revoked_at'), ('sessions', 'revoked_by'),
        ('users', 'login_attempts'), ('users', 'locked_until'), ('users', 'password_hash'),
        ('verifications', 'value_hash'), ('verifications', 'type')
      )`;
  assert.deepEqual(columns, []);

  const [enums] = await db.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS total FROM pg_type WHERE typname = 'verification_type'`;
  assert.equal(enums.total, 0);
});

// Dropping a column also drops every index that includes it.
test('sessions.user_id y verifications.identifier conservan índice', async () => {
  const indexes = await db.$queryRaw<{ indexname: string }[]>`
    SELECT indexname::text FROM pg_indexes
    WHERE schemaname = current_schema()
      AND indexname IN ('sessions_user_id_idx', 'verifications_identifier_idx')
    ORDER BY indexname`;
  assert.deepEqual(
    indexes.map((index) => index.indexname),
    ['sessions_user_id_idx', 'verifications_identifier_idx'],
  );
});
