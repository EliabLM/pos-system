-- #326 (spec #318): venta pendiente de aprobación (GLOSSARY.md). Es aditiva:
-- crea tres tablas y un enum nuevos y no toca tablas ni datos existentes. RLS
-- habilitado con la política de organización en las tres, como el resto de
-- tablas de tenant; la migración corre como owner.

-- CreateEnum
CREATE TYPE "pending_sale_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "pending_sales" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "customer_id" UUID,
    "status" "pending_sale_status" NOT NULL DEFAULT 'PENDING',
    "sale_status" "sale_status" NOT NULL,
    "due_date" TIMESTAMPTZ,
    "notes" TEXT,
    "total" DECIMAL(12,2) NOT NULL,
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ,
    "reason" TEXT,
    "sale_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pending_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_sale_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "pending_sale_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "unit_measure_id" UUID,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pending_sale_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_sale_payments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "pending_sale_id" UUID NOT NULL,
    "payment_method_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pending_sale_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pending_sales_organization_id_status_created_at_idx" ON "pending_sales"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "pending_sales_requested_by_id_created_at_idx" ON "pending_sales"("requested_by_id", "created_at");

-- CreateIndex
CREATE INDEX "pending_sales_shift_id_status_idx" ON "pending_sales"("shift_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pending_sales_organization_id_id_key" ON "pending_sales"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "pending_sales_organization_id_sale_id_key" ON "pending_sales"("organization_id", "sale_id");

-- CreateIndex
CREATE INDEX "pending_sale_items_pending_sale_id_idx" ON "pending_sale_items"("pending_sale_id");

-- CreateIndex
CREATE INDEX "pending_sale_items_product_id_idx" ON "pending_sale_items"("product_id");

-- CreateIndex
CREATE INDEX "pending_sale_payments_pending_sale_id_idx" ON "pending_sale_payments"("pending_sale_id");

-- CreateIndex
CREATE INDEX "pending_sale_payments_payment_method_id_idx" ON "pending_sale_payments"("payment_method_id");

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_org_store_fkey" FOREIGN KEY ("organization_id", "store_id") REFERENCES "stores"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_org_shift_fkey" FOREIGN KEY ("organization_id", "shift_id") REFERENCES "cash_shifts"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_org_seller_fkey" FOREIGN KEY ("organization_id", "seller_id") REFERENCES "sellers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_org_customer_fkey" FOREIGN KEY ("organization_id", "customer_id") REFERENCES "customers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_org_sale_fkey" FOREIGN KEY ("organization_id", "sale_id") REFERENCES "sales"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sale_items" ADD CONSTRAINT "pending_sale_items_org_pending_sale_fkey" FOREIGN KEY ("organization_id", "pending_sale_id") REFERENCES "pending_sales"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sale_items" ADD CONSTRAINT "pending_sale_items_org_product_fkey" FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sale_items" ADD CONSTRAINT "pending_sale_items_org_unit_measure_fkey" FOREIGN KEY ("organization_id", "unit_measure_id") REFERENCES "unit_measures"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sale_payments" ADD CONSTRAINT "pending_sale_payments_org_pending_sale_fkey" FOREIGN KEY ("organization_id", "pending_sale_id") REFERENCES "pending_sales"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pending_sale_payments" ADD CONSTRAINT "pending_sale_payments_org_payment_method_fkey" FOREIGN KEY ("organization_id", "payment_method_id") REFERENCES "payment_methods"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- CheckConstraints
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_total_check" CHECK ("total" >= 0);
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_sale_status_check" CHECK ("sale_status" IN ('PAID', 'PENDING'));
ALTER TABLE "pending_sale_items" ADD CONSTRAINT "pending_sale_items_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "pending_sale_items" ADD CONSTRAINT "pending_sale_items_unit_price_check" CHECK ("unit_price" >= 0);
ALTER TABLE "pending_sale_payments" ADD CONSTRAINT "pending_sale_payments_amount_check" CHECK ("amount" > 0);

-- Tenant isolation (#26)
ALTER TABLE "pending_sales" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pending_sales"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

ALTER TABLE "pending_sale_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pending_sale_items"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

ALTER TABLE "pending_sale_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pending_sale_payments"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );
