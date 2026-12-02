-- CC-POS-37 (#75): el vendedor es la persona a la que se atribuye una venta
-- (GLOSSARY.md). Entidad propia de la organización, sin cuenta ni membresía.
-- La venta gana una referencia obligatoria al vendedor; el usuario que la
-- registra se sigue guardando aparte en sales.user_id.

CREATE TABLE "sellers" (
  "id"              UUID        NOT NULL DEFAULT uuidv7(),
  "organization_id" UUID        NOT NULL,
  "name"            TEXT        NOT NULL,
  "is_active"       BOOLEAN     NOT NULL DEFAULT true,
  "is_deleted"      BOOLEAN     NOT NULL DEFAULT false,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "deleted_at"      TIMESTAMPTZ,
  CONSTRAINT "sellers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sellers_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Un nombre vivo por organización; el borrado lógico libera el nombre.
CREATE UNIQUE INDEX "sellers_organization_id_name_key"
  ON "sellers"("organization_id", "name") WHERE "deleted_at" IS NULL;
CREATE INDEX "sellers_organization_id_is_deleted_idx" ON "sellers"("organization_id", "is_deleted");

CREATE TRIGGER sellers_set_updated_at
  BEFORE UPDATE ON "sellers" FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- RLS (convención 2g), misma policy que suppliers y las demás tablas de tenant.
ALTER TABLE "sellers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "sellers"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

-- La venta apunta al vendedor atribuido. Las ventas que ya existan no tienen
-- uno: se les asigna un vendedor inactivo "Ventas anteriores" por organización,
-- así no se inventa una atribución y no vuelve a aparecer al vender.
ALTER TABLE "sales" ADD COLUMN "seller_id" UUID;

INSERT INTO "sellers" ("organization_id", "name", "is_active")
SELECT DISTINCT "organization_id", 'Ventas anteriores', false
FROM "sales"
ON CONFLICT DO NOTHING;

UPDATE "sales" s
SET "seller_id" = se."id"
FROM "sellers" se
WHERE s."seller_id" IS NULL
  AND se."organization_id" = s."organization_id"
  AND se."name" = 'Ventas anteriores';

ALTER TABLE "sales" ALTER COLUMN "seller_id" SET NOT NULL;
ALTER TABLE "sales"
  ADD CONSTRAINT "sales_seller_id_fkey" FOREIGN KEY ("seller_id")
  REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "sales_seller_id_idx" ON "sales"("seller_id");
