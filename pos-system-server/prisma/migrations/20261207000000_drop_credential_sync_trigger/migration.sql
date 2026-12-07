-- CC-POS-11b (#69): the user module and the seed now write accounts.password, so the
-- bridge from users.password_hash is removed. No column or row is dropped:
-- users.password_hash stays (nullable, no longer written) until a separate issue.
-- Revert: first copy accounts.password back into users.password_hash (passwords changed
-- after this migration only exist in accounts), then recreate the function and trigger
-- from 20261126000000_better_auth.

-- Before dropping it, give every user that has a hash a usable credential account.
-- A password already in the account is never overwritten: it can be newer than
-- users.password_hash (Better Auth writes only the account).
INSERT INTO "accounts" ("user_id", "provider_id", "account_id", "password", "created_at", "updated_at")
SELECT u."id", 'credential', u."id"::text, u."password_hash", now(), now()
FROM "users" u
WHERE u."password_hash" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "accounts" a
    WHERE a."user_id" = u."id" AND a."provider_id" = 'credential' AND a."password" IS NOT NULL
  )
ON CONFLICT ("provider_id", "account_id") DO UPDATE
  SET "password" = EXCLUDED."password"
  WHERE "accounts"."password" IS NULL;

-- Abort (and keep the trigger) if anyone with a password would be left without one.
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
    RAISE EXCEPTION '#69: % user(s) would be left without a password in accounts', missing;
  END IF;
END;
$$;

DROP TRIGGER users_sync_credential_account ON "users";
DROP FUNCTION sync_credential_account();
