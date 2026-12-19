-- #579 (spec #573): Gasto y Categoría de gasto (GLOSSARY.md, ADR 0063). Crea dos
-- tablas con RLS y la lista inicial de categorías de gasto para cada
-- organización que ya existe; las nuevas la reciben al crearse.

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "expense_date" DATE NOT NULL,
    "category_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "payment_method_id" UUID NOT NULL,
    "store_id" UUID,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expense_categories_organization_id_is_deleted_idx" ON "expense_categories"("organization_id", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_organization_id_id_key" ON "expense_categories"("organization_id", "id");

-- CreateIndex
CREATE INDEX "expenses_organization_id_is_deleted_expense_date_idx" ON "expenses"("organization_id", "is_deleted", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_category_id_idx" ON "expenses"("category_id");

-- CreateIndex
CREATE INDEX "expenses_payment_method_id_idx" ON "expenses"("payment_method_id");

-- CreateIndex
CREATE INDEX "expenses_store_id_idx" ON "expenses"("store_id");

-- CreateIndex
CREATE INDEX "expenses_created_by_id_idx" ON "expenses"("created_by_id");

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_org_category_fkey" FOREIGN KEY ("organization_id", "category_id") REFERENCES "expense_categories"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_org_payment_method_fkey" FOREIGN KEY ("organization_id", "payment_method_id") REFERENCES "payment_methods"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_org_store_fkey" FOREIGN KEY ("organization_id", "store_id") REFERENCES "stores"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Un nombre vivo por organización, como los demás catálogos.
CREATE UNIQUE INDEX "expense_categories_organization_id_name_key" ON "expense_categories"("organization_id", "name") WHERE "deleted_at" IS NULL;

-- CheckConstraints
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_name_check" CHECK (btrim("name") <> '');
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_check" CHECK ("amount" > 0);

-- Tenant isolation (#26)
ALTER TABLE "expense_categories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "expense_categories"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "expenses"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER expense_categories_set_updated_at BEFORE UPDATE ON "expense_categories"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER expenses_set_updated_at BEFORE UPDATE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Lista inicial para las organizaciones que ya existen (la misma de
-- INITIAL_EXPENSE_CATEGORIES en packages/core/src/domain/initial-catalog.ts).
INSERT INTO "expense_categories" ("organization_id", "name", "updated_at")
SELECT o."id", c."name", CURRENT_TIMESTAMP
FROM "organizations" o
CROSS JOIN (VALUES ('Arriendo'), ('Servicios públicos'), ('Nómina'), ('Transporte'), ('Publicidad'), ('Mantenimiento'), ('Otros')) AS c("name")
ON CONFLICT DO NOTHING;
