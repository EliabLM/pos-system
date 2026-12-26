CREATE TYPE "loan_payment_kind" AS ENUM ('PAYMENT', 'PREPAYMENT');

ALTER TABLE "loans" ADD COLUMN "plan_version" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "loans" ADD CONSTRAINT "loans_plan_version_check" CHECK ("plan_version" >= 0);

ALTER TABLE "loans" DROP CONSTRAINT "loans_plan_check";

ALTER TABLE "loans" ADD CONSTRAINT "loans_plan_check" CHECK (
  (
    "plan_kind" IS NULL AND "plan_frequency" IS NULL AND "plan_installments" IS NULL AND "plan_installment" IS NULL
    AND "plan_total" IS NULL AND "plan_first_date" IS NULL AND "plan_final_date" IS NULL AND "plan_monthly_rate" IS NULL
  )
  OR (
    "plan_kind" IS NOT NULL AND "plan_kind" = 'EQUAL' AND "plan_final_date" IS NULL
    AND "plan_frequency" IS NOT NULL AND "plan_first_date" IS NOT NULL
    AND "plan_installments" BETWEEN 1 AND 400
    AND "plan_installment" > 0
    AND "plan_total" > 0
    AND ("plan_version" > 0 OR "plan_total" >= "principal")
    AND "plan_total" > "plan_installment" * ("plan_installments" - 1)
    AND "plan_total" < "plan_installment" * "plan_installments" + "plan_installments"
    AND ("plan_monthly_rate" IS NULL OR ("plan_monthly_rate" > 0 AND "plan_monthly_rate" <= 100))
  )
  OR (
    "plan_kind" IS NOT NULL AND "plan_kind" = 'INTEREST_ONLY' AND "plan_total" IS NULL
    AND "plan_frequency" IS NOT NULL AND "plan_first_date" IS NOT NULL
    AND "plan_final_date" IS NOT NULL AND "plan_final_date" >= "plan_first_date"
    AND "plan_installments" BETWEEN 1 AND 400
    AND "plan_installment" > 0
    AND ("plan_monthly_rate" IS NULL OR ("plan_monthly_rate" > 0 AND "plan_monthly_rate" <= 100))
  )
);

ALTER TABLE "loan_payments"
  ADD COLUMN "kind" "loan_payment_kind" NOT NULL DEFAULT 'PAYMENT',
  ADD COLUMN "plan_version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "replaced_plan" JSONB;

ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_prepayment_check" CHECK (
  ("kind" = 'PAYMENT' AND "replaced_plan" IS NULL) OR ("kind" = 'PREPAYMENT' AND "interest" = 0)
);

CREATE TABLE "loan_discounts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "discount_date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "plan_version" INTEGER NOT NULL,
    "replaced_plan" JSONB,
    "created_by_id" UUID NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "loan_discounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "loan_discounts_organization_id_is_deleted_discount_date_idx" ON "loan_discounts"("organization_id", "is_deleted", "discount_date");
CREATE INDEX "loan_discounts_loan_id_idx" ON "loan_discounts"("loan_id");
CREATE INDEX "loan_discounts_created_by_id_idx" ON "loan_discounts"("created_by_id");

ALTER TABLE "loan_discounts" ADD CONSTRAINT "loan_discounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_discounts" ADD CONSTRAINT "loan_discounts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_discounts" ADD CONSTRAINT "loan_discounts_org_loan_fkey" FOREIGN KEY ("organization_id", "loan_id") REFERENCES "loans"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "loan_discounts" ADD CONSTRAINT "loan_discounts_amount_check" CHECK ("amount" > 0);
ALTER TABLE "loan_discounts" ADD CONSTRAINT "loan_discounts_reason_check" CHECK (length(btrim("reason")) > 0);
ALTER TABLE "loan_discounts" ADD CONSTRAINT "loan_discounts_plan_version_check" CHECK ("plan_version" >= 0);

ALTER TABLE "loan_discounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "loan_discounts"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER loan_discounts_set_updated_at BEFORE UPDATE ON "loan_discounts"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
