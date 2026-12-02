-- CC-POS-37 (#75, revised by Eliab, option a): a seller may be linked to an
-- account. Every OWNER/ADMIN gets its own seller (created with the membership
-- from now on; backfilled here), so the quick sale can attribute by default to
-- whoever registers it. Sellers created by the owner keep user_id NULL.

ALTER TABLE "sellers" ADD COLUMN "user_id" UUID;
ALTER TABLE "sellers"
  ADD CONSTRAINT "sellers_user_id_fkey" FOREIGN KEY ("user_id")
  REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One linked seller per user in each organization.
CREATE UNIQUE INDEX "sellers_organization_id_user_id_key"
  ON "sellers"("organization_id", "user_id") WHERE "user_id" IS NOT NULL;
CREATE INDEX "sellers_user_id_idx" ON "sellers"("user_id");

-- Two administrators may share a name: the name is unique per organization
-- only among sellers without an account.
DROP INDEX "sellers_organization_id_name_key";
CREATE UNIQUE INDEX "sellers_organization_id_name_key"
  ON "sellers"("organization_id", "name")
  WHERE "deleted_at" IS NULL AND "user_id" IS NULL;

-- Own seller for every usable membership that already exists (same rule as
-- ACTIVE_MEMBERSHIP_WHERE: ACTIVE, not deleted). INVITED and REVOKED accounts
-- have no access and must not get a seller. Historical sales keep their
-- attributed seller (the "Ventas anteriores" backfill is untouched).
INSERT INTO "sellers" ("organization_id", "user_id", "name")
SELECT m."organization_id", m."user_id", u."name"
FROM "memberships" m
JOIN "users" u ON u."id" = m."user_id"
WHERE m."deleted_at" IS NULL AND m."status" = 'ACTIVE'
ON CONFLICT DO NOTHING;
