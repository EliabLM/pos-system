-- CC-POS-38 (#76): cash registers (cajas, GLOSSARY.md). A cash register is a
-- physical checkout point of a store; every store is created with its
-- "Caja principal" in the same transaction. Registers are deactivated, never
-- hard deleted, because turns depend on them.

-- CreateTable
CREATE TABLE "cash_registers" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "cash_registers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_registers_organization_id_is_deleted_idx" ON "cash_registers"("organization_id", "is_deleted");
CREATE INDEX "cash_registers_store_id_is_deleted_idx" ON "cash_registers"("store_id", "is_deleted");

-- Soft-delete uniqueness: one live register per name inside a store.
CREATE UNIQUE INDEX "cash_registers_store_id_name_key" ON "cash_registers"("store_id", "name") WHERE "deleted_at" IS NULL;

-- AddForeignKey
ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenant isolation (defense in depth on top of the app filter), like stores.
ALTER TABLE "cash_registers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "cash_registers"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

-- updated_at is also set on non-Prisma writes (Fase 1 paso 2c trigger).
CREATE TRIGGER cash_registers_set_updated_at BEFORE UPDATE ON "cash_registers"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
