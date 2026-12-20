BEGIN;

ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "unit_cost" DECIMAL(12,2);

ALTER TABLE "sale_items" DISABLE TRIGGER USER;

UPDATE "sale_items" si
SET "unit_cost" = p."cost_price"
FROM "products" p
WHERE p."id" = si."product_id"
  AND si."unit_cost" IS NULL;

ALTER TABLE "sale_items" ENABLE TRIGGER USER;

ALTER TABLE "sale_items" ALTER COLUMN "unit_cost" SET NOT NULL;

ALTER TABLE "sale_items" DROP CONSTRAINT IF EXISTS "sale_items_unit_cost_check";

ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_unit_cost_check" CHECK ("unit_cost" >= 0);

COMMIT;
