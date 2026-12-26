CREATE TABLE "loans" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "lender" TEXT NOT NULL,
    "principal" DECIMAL(12,2) NOT NULL,
    "loan_date" DATE NOT NULL,
    "notes" TEXT,
    "disbursed_on" DATE,
    "payment_method_id" UUID,
    "disbursed_amount" DECIMAL(12,2),
    "created_by_id" UUID NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "loans_organization_id_id_key" ON "loans"("organization_id", "id");
CREATE INDEX "loans_organization_id_is_deleted_loan_date_idx" ON "loans"("organization_id", "is_deleted", "loan_date");
CREATE INDEX "loans_payment_method_id_idx" ON "loans"("payment_method_id");
CREATE INDEX "loans_created_by_id_idx" ON "loans"("created_by_id");

ALTER TABLE "loans" ADD CONSTRAINT "loans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loans" ADD CONSTRAINT "loans_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loans" ADD CONSTRAINT "loans_org_payment_method_fkey" FOREIGN KEY ("organization_id", "payment_method_id") REFERENCES "payment_methods"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "loans" ADD CONSTRAINT "loans_lender_check" CHECK (btrim("lender") <> '');
ALTER TABLE "loans" ADD CONSTRAINT "loans_principal_check" CHECK ("principal" > 0);
ALTER TABLE "loans" ADD CONSTRAINT "loans_disbursement_check" CHECK (
  ("disbursed_on" IS NULL AND "payment_method_id" IS NULL AND "disbursed_amount" IS NULL)
  OR ("disbursed_on" IS NOT NULL AND "payment_method_id" IS NOT NULL AND "disbursed_amount" > 0 AND "disbursed_amount" <= "principal")
);

ALTER TABLE "loans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "loans"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER loans_set_updated_at BEFORE UPDATE ON "loans"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
