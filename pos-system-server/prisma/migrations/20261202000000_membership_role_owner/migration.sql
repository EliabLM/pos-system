-- CC-POS-36 (#74), step 1 of 2: today's ADMIN role is renamed to OWNER
-- (propietario, GLOSSARY.md). Renaming the value keeps existing memberships
-- and invitations: every ADMIN becomes OWNER with the same permissions.
-- Step 2 (next migration) renames SELLER to ADMIN.
ALTER TYPE "membership_role" RENAME VALUE 'ADMIN' TO 'OWNER';
