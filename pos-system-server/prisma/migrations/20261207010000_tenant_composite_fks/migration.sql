-- #26: the database also enforces the organization. Additive: no column, row or
-- constraint is removed (the plain FKs stay, with their ON DELETE behavior).
-- If a row already points across organizations the FK below fails and the whole
-- migration rolls back: run scripts/db/tenant-preflight.sql before deploying.
-- Revert (only if ever needed; older app images work with it in place):
--   drop the *_org_*_fkey constraints, the *_organization_id_id_key indexes, the
--   *_set_organization triggers and organization_id from the three child tables
--   (restore their tenant_isolation policy first, see 20260820180000_tenant_rls).

-- ============================================================
-- Child tables get the organization of their parent.
-- ============================================================
ALTER TABLE "sale_items" ADD COLUMN "organization_id" UUID;
-- Backfill without firing triggers: updated_at must not change and payments of
-- closed shifts are otherwise immutable.
ALTER TABLE "sale_items" DISABLE TRIGGER USER;
UPDATE "sale_items" c SET "organization_id" = p."organization_id" FROM "sales" p WHERE p."id" = c."sale_id";
ALTER TABLE "sale_items" ENABLE TRIGGER USER;
ALTER TABLE "sale_items" ALTER COLUMN "organization_id" SET NOT NULL;

ALTER TABLE "sale_payments" ADD COLUMN "organization_id" UUID;
-- Backfill without firing triggers: updated_at must not change and payments of
-- closed shifts are otherwise immutable.
ALTER TABLE "sale_payments" DISABLE TRIGGER USER;
UPDATE "sale_payments" c SET "organization_id" = p."organization_id" FROM "sales" p WHERE p."id" = c."sale_id";
ALTER TABLE "sale_payments" ENABLE TRIGGER USER;
ALTER TABLE "sale_payments" ALTER COLUMN "organization_id" SET NOT NULL;

ALTER TABLE "purchase_items" ADD COLUMN "organization_id" UUID;
-- Backfill without firing triggers: updated_at must not change and payments of
-- closed shifts are otherwise immutable.
ALTER TABLE "purchase_items" DISABLE TRIGGER USER;
UPDATE "purchase_items" c SET "organization_id" = p."organization_id" FROM "purchases" p WHERE p."id" = c."purchase_id";
ALTER TABLE "purchase_items" ENABLE TRIGGER USER;
ALTER TABLE "purchase_items" ALTER COLUMN "organization_id" SET NOT NULL;

-- Writers (including images deployed before this migration) do not send the
-- column: it is copied from the parent on insert. Runs with the caller's rights,
-- so under RLS a parent of another organization stays invisible.
CREATE FUNCTION sale_items_set_organization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."organization_id" IS NULL THEN
    SELECT "organization_id" INTO NEW."organization_id" FROM "sales" WHERE "id" = NEW."sale_id";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_items_set_organization BEFORE INSERT ON "sale_items"
  FOR EACH ROW EXECUTE FUNCTION sale_items_set_organization();

CREATE FUNCTION sale_payments_set_organization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."organization_id" IS NULL THEN
    SELECT "organization_id" INTO NEW."organization_id" FROM "sales" WHERE "id" = NEW."sale_id";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_payments_set_organization BEFORE INSERT ON "sale_payments"
  FOR EACH ROW EXECUTE FUNCTION sale_payments_set_organization();

CREATE FUNCTION purchase_items_set_organization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."organization_id" IS NULL THEN
    SELECT "organization_id" INTO NEW."organization_id" FROM "purchases" WHERE "id" = NEW."purchase_id";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_items_set_organization BEFORE INSERT ON "purchase_items"
  FOR EACH ROW EXECUTE FUNCTION purchase_items_set_organization();

-- ============================================================
-- Their policy can now compare the column instead of querying the parent.
-- ============================================================
DROP POLICY tenant_isolation ON "sale_items";
CREATE POLICY tenant_isolation ON "sale_items"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

DROP POLICY tenant_isolation ON "sale_payments";
CREATE POLICY tenant_isolation ON "sale_payments"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

DROP POLICY tenant_isolation ON "purchase_items";
CREATE POLICY tenant_isolation ON "purchase_items"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

-- ============================================================
-- Composite FKs (organization_id, x_id): FK checks ignore RLS, so they also
-- stop the owner and any code path with access to every organization.
-- ============================================================
-- CreateIndex
CREATE UNIQUE INDEX "stores_organization_id_id_key" ON "stores"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_shifts_organization_id_id_key" ON "cash_shifts"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "unit_measures_organization_id_id_key" ON "unit_measures"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "products_organization_id_id_key" ON "products"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_organization_id_id_key" ON "customers"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_organization_id_id_key" ON "suppliers"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sellers_organization_id_id_key" ON "sellers"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_methods_organization_id_id_key" ON "payment_methods"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_organization_id_id_key" ON "sales"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_organization_id_id_key" ON "purchases"("organization_id", "id");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_org_store_fkey" FOREIGN KEY ("organization_id", "store_id") REFERENCES "stores"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_org_customer_fkey" FOREIGN KEY ("organization_id", "customer_id") REFERENCES "customers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_org_seller_fkey" FOREIGN KEY ("organization_id", "seller_id") REFERENCES "sellers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_org_shift_fkey" FOREIGN KEY ("organization_id", "shift_id") REFERENCES "cash_shifts"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_org_sale_fkey" FOREIGN KEY ("organization_id", "sale_id") REFERENCES "sales"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_org_product_fkey" FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_org_unit_measure_fkey" FOREIGN KEY ("organization_id", "unit_measure_id") REFERENCES "unit_measures"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_org_sale_fkey" FOREIGN KEY ("organization_id", "sale_id") REFERENCES "sales"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_org_payment_method_fkey" FOREIGN KEY ("organization_id", "payment_method_id") REFERENCES "payment_methods"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_org_shift_fkey" FOREIGN KEY ("organization_id", "shift_id") REFERENCES "cash_shifts"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_org_supplier_fkey" FOREIGN KEY ("organization_id", "supplier_id") REFERENCES "suppliers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_org_purchase_fkey" FOREIGN KEY ("organization_id", "purchase_id") REFERENCES "purchases"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_org_product_fkey" FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_org_product_fkey" FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

