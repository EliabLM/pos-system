CREATE TYPE "loan_plan_frequency" AS ENUM ('DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY');

ALTER TABLE "loans"
  ADD COLUMN "plan_frequency" "loan_plan_frequency",
  ADD COLUMN "plan_installments" INTEGER,
  ADD COLUMN "plan_installment" DECIMAL(12,2),
  ADD COLUMN "plan_total" DECIMAL(12,2),
  ADD COLUMN "plan_first_date" DATE,
  ADD COLUMN "plan_monthly_rate" DECIMAL(5,2);

ALTER TABLE "loans" ADD CONSTRAINT "loans_plan_check" CHECK (
  (
    "plan_frequency" IS NULL AND "plan_installments" IS NULL AND "plan_installment" IS NULL
    AND "plan_total" IS NULL AND "plan_first_date" IS NULL AND "plan_monthly_rate" IS NULL
  )
  OR (
    "plan_frequency" IS NOT NULL AND "plan_first_date" IS NOT NULL
    AND "plan_installments" BETWEEN 1 AND 400
    AND "plan_installment" > 0
    AND "plan_total" >= "principal"
    AND "plan_total" > "plan_installment" * ("plan_installments" - 1)
    AND "plan_total" < "plan_installment" * "plan_installments" + "plan_installments"
    AND ("plan_monthly_rate" IS NULL OR ("plan_monthly_rate" > 0 AND "plan_monthly_rate" <= 100))
  )
);
