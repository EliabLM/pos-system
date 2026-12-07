-- CC-POS-11b (#69, point 3). DESTRUCTIVE: drops the columns of the custom JWT, of the
-- per-account lockout and the old password copy. Back up before deploying; the data
-- cannot be rebuilt from the database afterwards.
-- The previous client image still selects these columns, so it stops working as soon
-- as this runs: deploy the new client together with it.

-- users.password_hash may be the only copy of a password. Abort, with nothing dropped,
-- unless every user that has one also has a password in its credential account.
-- (The values may differ: the account holds the current one.)
LOCK TABLE "users", "accounts" IN SHARE MODE;

DO $$
DECLARE
  missing bigint;
BEGIN
  SELECT count(*) INTO missing
  FROM "users" u
  WHERE u."password_hash" IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM "accounts" a
      WHERE a."user_id" = u."id" AND a."provider_id" = 'credential' AND a."password" IS NOT NULL
    );
  IF missing > 0 THEN
    RAISE EXCEPTION '#69: % user(s) have a password only in users.password_hash', missing;
  END IF;
END;
$$;

-- Dropping a column also drops the indexes that include it:
-- sessions_token_hash_key, sessions_token_hash_idx, sessions_refresh_token_hash_key,
-- sessions_user_id_is_active_idx, verifications_value_hash_key and
-- verifications_identifier_type_used_idx. The last block restores the two lookups.
ALTER TABLE "sessions"
  DROP COLUMN "token_hash",
  DROP COLUMN "refresh_token_hash",
  DROP COLUMN "rotated_from",
  DROP COLUMN "is_active",
  DROP COLUMN "revoked_at",
  DROP COLUMN "revoked_by";

ALTER TABLE "users"
  DROP COLUMN "login_attempts",
  DROP COLUMN "locked_until",
  DROP COLUMN "password_hash";

ALTER TABLE "verifications"
  DROP COLUMN "value_hash",
  DROP COLUMN "type";

DROP TYPE "verification_type";

CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");
