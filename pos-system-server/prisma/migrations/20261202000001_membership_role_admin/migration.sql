-- CC-POS-36 (#74), step 2 of 2: today's SELLER role is renamed to ADMIN
-- (administrador, GLOSSARY.md). Step 1 freed the ADMIN name by renaming it to
-- OWNER. Every SELLER membership or invitation becomes ADMIN with the same
-- permissions; SELLER no longer exists as a role.
ALTER TYPE "membership_role" RENAME VALUE 'SELLER' TO 'ADMIN';

-- Renaming the value already updates the defaults; kept explicit.
ALTER TABLE "memberships" ALTER COLUMN "role" SET DEFAULT 'ADMIN';
ALTER TABLE "invitations" ALTER COLUMN "role" SET DEFAULT 'ADMIN';
