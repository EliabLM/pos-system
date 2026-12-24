CREATE TABLE "supplier_discounts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "discount_date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "supplier_discounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supplier_discounts_purchase_id_idx" ON "supplier_discounts"("purchase_id");
CREATE INDEX "supplier_discounts_supplier_id_idx" ON "supplier_discounts"("supplier_id");
CREATE INDEX "supplier_discounts_created_by_id_idx" ON "supplier_discounts"("created_by_id");
CREATE INDEX "supplier_discounts_organization_id_is_deleted_discount_date_idx" ON "supplier_discounts"("organization_id", "is_deleted", "discount_date");

ALTER TABLE "supplier_discounts" ADD CONSTRAINT "supplier_discounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_discounts" ADD CONSTRAINT "supplier_discounts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_discounts" ADD CONSTRAINT "supplier_discounts_org_supplier_fkey" FOREIGN KEY ("organization_id", "supplier_id") REFERENCES "suppliers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "supplier_discounts" ADD CONSTRAINT "supplier_discounts_org_purchase_fkey" FOREIGN KEY ("organization_id", "purchase_id") REFERENCES "purchases"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_discounts" ADD CONSTRAINT "supplier_discounts_amount_check" CHECK ("amount" > 0);
ALTER TABLE "supplier_discounts" ADD CONSTRAINT "supplier_discounts_reason_check" CHECK (length(btrim("reason")) > 0);

ALTER TABLE "supplier_discounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "supplier_discounts"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER supplier_discounts_set_updated_at BEFORE UPDATE ON "supplier_discounts"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
