CREATE TABLE "receivable_write_offs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "sale_id" UUID,
    "customer_opening_balance_id" UUID,
    "reason" TEXT NOT NULL,
    "marked_by_id" UUID NOT NULL,
    "marked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undone_by_id" UUID,
    "undone_at" TIMESTAMPTZ,

    CONSTRAINT "receivable_write_offs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "receivable_write_offs_one_target_check" CHECK (num_nonnulls("sale_id", "customer_opening_balance_id") = 1),
    CONSTRAINT "receivable_write_offs_undone_check" CHECK (("undone_at" IS NULL) = ("undone_by_id" IS NULL)),
    CONSTRAINT "receivable_write_offs_reason_check" CHECK (length(btrim("reason")) > 0)
);

CREATE INDEX "receivable_write_offs_organization_id_marked_at_idx" ON "receivable_write_offs"("organization_id", "marked_at");
CREATE INDEX "receivable_write_offs_sale_id_idx" ON "receivable_write_offs"("sale_id");
CREATE INDEX "receivable_write_offs_customer_opening_balance_id_idx" ON "receivable_write_offs"("customer_opening_balance_id");
CREATE INDEX "receivable_write_offs_marked_by_id_idx" ON "receivable_write_offs"("marked_by_id");
CREATE INDEX "receivable_write_offs_undone_by_id_idx" ON "receivable_write_offs"("undone_by_id");
CREATE UNIQUE INDEX "receivable_write_offs_active_sale_key" ON "receivable_write_offs"("sale_id") WHERE "undone_at" IS NULL AND "sale_id" IS NOT NULL;
CREATE UNIQUE INDEX "receivable_write_offs_active_opening_balance_key" ON "receivable_write_offs"("customer_opening_balance_id") WHERE "undone_at" IS NULL AND "customer_opening_balance_id" IS NOT NULL;

ALTER TABLE "receivable_write_offs" ADD CONSTRAINT "receivable_write_offs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "receivable_write_offs" ADD CONSTRAINT "receivable_write_offs_marked_by_id_fkey" FOREIGN KEY ("marked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "receivable_write_offs" ADD CONSTRAINT "receivable_write_offs_undone_by_id_fkey" FOREIGN KEY ("undone_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "receivable_write_offs" ADD CONSTRAINT "receivable_write_offs_org_sale_fkey" FOREIGN KEY ("organization_id", "sale_id") REFERENCES "sales"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "receivable_write_offs" ADD CONSTRAINT "receivable_write_offs_org_opening_balance_fkey" FOREIGN KEY ("organization_id", "customer_opening_balance_id") REFERENCES "customer_opening_balances"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "receivable_write_offs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "receivable_write_offs"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );
