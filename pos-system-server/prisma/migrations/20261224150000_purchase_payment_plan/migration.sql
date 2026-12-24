CREATE TYPE "payment_plan_frequency" AS ENUM ('ONCE', 'WEEKLY', 'BIWEEKLY', 'MONTHLY');

ALTER TABLE "purchases"
  ADD COLUMN "plan_frequency" "payment_plan_frequency",
  ADD COLUMN "plan_installment" DECIMAL(12,2),
  ADD COLUMN "plan_first_date" DATE,
  ADD COLUMN "plan_set_at" TIMESTAMPTZ;

ALTER TABLE "purchases" ADD CONSTRAINT "purchases_payment_plan_check" CHECK (
  ("plan_frequency" IS NULL AND "plan_installment" IS NULL AND "plan_first_date" IS NULL AND "plan_set_at" IS NULL)
  OR ("plan_frequency" = 'ONCE' AND "plan_installment" IS NULL AND "plan_first_date" IS NOT NULL AND "plan_set_at" IS NOT NULL)
  OR ("plan_frequency" <> 'ONCE' AND "plan_installment" > 0 AND "plan_first_date" IS NOT NULL AND "plan_set_at" IS NOT NULL)
);
