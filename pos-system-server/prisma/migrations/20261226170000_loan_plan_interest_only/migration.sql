CREATE TYPE "loan_plan_kind" AS ENUM ('EQUAL', 'INTEREST_ONLY');

ALTER TABLE "loans"
  ADD COLUMN "plan_kind" "loan_plan_kind",
  ADD COLUMN "plan_final_date" DATE;

UPDATE "loans" SET "plan_kind" = 'EQUAL' WHERE "plan_frequency" IS NOT NULL;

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
    AND "plan_total" >= "principal"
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
