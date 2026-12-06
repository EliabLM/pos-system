-- #28 — Índices para los listados paginados (más recientes primero).
--
-- Ventas, compras y clientes se listan por organización, sin borrados y en
-- orden de `created_at` descendente; los movimientos de stock, por
-- organización y fecha. Con estos índices una página lee solo sus filas en
-- vez de recorrer y ordenar toda la tabla de la organización.
--
-- El índice de clientes reemplaza a (organization_id, is_deleted): su prefijo
-- cubre las mismas consultas.
--
-- CREATE INDEX sin CONCURRENTLY: `prisma migrate deploy` corre cada migración
-- en una transacción. Bloquea escrituras en estas tablas mientras se crea
-- (segundos con los volúmenes actuales).

DROP INDEX "customers_organization_id_is_deleted_idx";
CREATE INDEX "customers_organization_id_is_deleted_created_at_idx" ON "customers"("organization_id", "is_deleted", "created_at");

CREATE INDEX "purchases_organization_id_is_deleted_created_at_idx" ON "purchases"("organization_id", "is_deleted", "created_at");

CREATE INDEX "sales_organization_id_is_deleted_created_at_idx" ON "sales"("organization_id", "is_deleted", "created_at");

CREATE INDEX "stock_movements_organization_id_created_at_idx" ON "stock_movements"("organization_id", "created_at");
