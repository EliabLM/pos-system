-- CC-POS-36 (#74), paso 1 de 2: el rol ADMIN de hoy pasa a llamarse OWNER
-- (propietario, GLOSSARY.md). Renombrar el valor conserva las membresías e
-- invitaciones que ya existen: todo ADMIN queda como OWNER, con los mismos
-- permisos. El paso 2 (migración siguiente) renombra SELLER a ADMIN.
ALTER TYPE "membership_role" RENAME VALUE 'ADMIN' TO 'OWNER';
