ALTER TABLE "sale_payments" ALTER COLUMN "sale_id" DROP NOT NULL;
ALTER TABLE "sale_payments" ADD COLUMN "customer_opening_balance_id" UUID;

CREATE INDEX "sale_payments_customer_opening_balance_id_idx" ON "sale_payments"("customer_opening_balance_id");

ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_org_opening_balance_fkey" FOREIGN KEY ("organization_id", "customer_opening_balance_id") REFERENCES "customer_opening_balances"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_one_owner_check"
  CHECK (num_nonnulls("sale_id", "customer_opening_balance_id") = 1);

CREATE OR REPLACE FUNCTION sale_payments_set_organization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."organization_id" IS NULL AND NEW."sale_id" IS NOT NULL THEN
    SELECT "organization_id" INTO NEW."organization_id" FROM "sales" WHERE "id" = NEW."sale_id";
  END IF;
  IF NEW."organization_id" IS NULL AND NEW."customer_opening_balance_id" IS NOT NULL THEN
    SELECT "organization_id" INTO NEW."organization_id" FROM "customer_opening_balances" WHERE "id" = NEW."customer_opening_balance_id";
  END IF;
  RETURN NEW;
END $$;
