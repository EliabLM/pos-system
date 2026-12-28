CREATE TABLE "customer_opening_balances" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "due_date" DATE NOT NULL,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "customer_opening_balances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_opening_balances_organization_id_id_key" ON "customer_opening_balances"("organization_id", "id");
CREATE INDEX "customer_opening_balances_organization_id_is_deleted_due_da_idx" ON "customer_opening_balances"("organization_id", "is_deleted", "due_date");
CREATE INDEX "customer_opening_balances_customer_id_idx" ON "customer_opening_balances"("customer_id");
CREATE INDEX "customer_opening_balances_store_id_idx" ON "customer_opening_balances"("store_id");
CREATE INDEX "customer_opening_balances_created_by_id_idx" ON "customer_opening_balances"("created_by_id");

ALTER TABLE "customer_opening_balances" ADD CONSTRAINT "customer_opening_balances_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_opening_balances" ADD CONSTRAINT "customer_opening_balances_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_opening_balances" ADD CONSTRAINT "customer_opening_balances_org_customer_fkey" FOREIGN KEY ("organization_id", "customer_id") REFERENCES "customers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "customer_opening_balances" ADD CONSTRAINT "customer_opening_balances_org_store_fkey" FOREIGN KEY ("organization_id", "store_id") REFERENCES "stores"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "customer_opening_balances" ADD CONSTRAINT "customer_opening_balances_amount_check" CHECK ("amount" > 0);

ALTER TABLE "customer_opening_balances" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "customer_opening_balances"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER customer_opening_balances_set_updated_at BEFORE UPDATE ON "customer_opening_balances"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
