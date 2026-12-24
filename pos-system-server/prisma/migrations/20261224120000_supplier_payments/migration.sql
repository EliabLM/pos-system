ALTER TABLE "purchases" ADD COLUMN "payments_tracked" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "purchases" DISABLE TRIGGER "purchases_set_updated_at";
UPDATE "purchases" SET "payments_tracked" = false WHERE "status" = 'RECEIVED';
ALTER TABLE "purchases" ENABLE TRIGGER "purchases_set_updated_at";

CREATE TABLE "supplier_payments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "purchase_id" UUID,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "payment_method_id" UUID NOT NULL,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supplier_payments_organization_id_is_deleted_payment_date_idx" ON "supplier_payments"("organization_id", "is_deleted", "payment_date");
CREATE INDEX "supplier_payments_purchase_id_idx" ON "supplier_payments"("purchase_id");
CREATE INDEX "supplier_payments_supplier_id_idx" ON "supplier_payments"("supplier_id");
CREATE INDEX "supplier_payments_payment_method_id_idx" ON "supplier_payments"("payment_method_id");
CREATE INDEX "supplier_payments_created_by_id_idx" ON "supplier_payments"("created_by_id");

ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_org_supplier_fkey" FOREIGN KEY ("organization_id", "supplier_id") REFERENCES "suppliers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_org_purchase_fkey" FOREIGN KEY ("organization_id", "purchase_id") REFERENCES "purchases"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_org_payment_method_fkey" FOREIGN KEY ("organization_id", "payment_method_id") REFERENCES "payment_methods"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_payable_check" CHECK (num_nonnulls("purchase_id") = 1);

ALTER TABLE "supplier_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "supplier_payments"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER supplier_payments_set_updated_at BEFORE UPDATE ON "supplier_payments"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
