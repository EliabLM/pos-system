-- CC-POS-36 (#74), paso 2 de 2: el rol SELLER de hoy pasa a llamarse ADMIN
-- (administrador, GLOSSARY.md). El paso 1 ya liberó el nombre ADMIN al
-- renombrarlo a OWNER. Toda membresía o invitación SELLER queda como ADMIN,
-- con los mismos permisos; SELLER deja de existir como rol.
ALTER TYPE "membership_role" RENAME VALUE 'SELLER' TO 'ADMIN';

-- Renombrar el valor ya actualiza los defaults; se dejan explícitos.
ALTER TABLE "memberships" ALTER COLUMN "role" SET DEFAULT 'ADMIN';
ALTER TABLE "invitations" ALTER COLUMN "role" SET DEFAULT 'ADMIN';
