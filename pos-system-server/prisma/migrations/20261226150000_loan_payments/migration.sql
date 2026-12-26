CREATE TABLE "loan_payments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "interest" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "payment_method_id" UUID NOT NULL,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "loan_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "loan_payments_organization_id_is_deleted_payment_date_idx" ON "loan_payments"("organization_id", "is_deleted", "payment_date");
CREATE INDEX "loan_payments_loan_id_idx" ON "loan_payments"("loan_id");
CREATE INDEX "loan_payments_payment_method_id_idx" ON "loan_payments"("payment_method_id");
CREATE INDEX "loan_payments_created_by_id_idx" ON "loan_payments"("created_by_id");

ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_org_loan_fkey" FOREIGN KEY ("organization_id", "loan_id") REFERENCES "loans"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_org_payment_method_fkey" FOREIGN KEY ("organization_id", "payment_method_id") REFERENCES "payment_methods"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_interest_check" CHECK ("interest" >= 0 AND "interest" <= "amount");

ALTER TABLE "loan_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "loan_payments"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER loan_payments_set_updated_at BEFORE UPDATE ON "loan_payments"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
