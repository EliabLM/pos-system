CREATE TYPE "payment_receipt_target" AS ENUM ('SUPPLIER_PAYMENT', 'LOAN', 'LOAN_PAYMENT');

CREATE TABLE "payment_receipts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_receipts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment_receipt_links" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "target_type" "payment_receipt_target" NOT NULL,
    "target_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_receipt_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_receipts_storage_key_key" ON "payment_receipts"("storage_key");
CREATE UNIQUE INDEX "payment_receipts_organization_id_id_key" ON "payment_receipts"("organization_id", "id");
CREATE INDEX "payment_receipts_created_by_id_idx" ON "payment_receipts"("created_by_id");
CREATE UNIQUE INDEX "payment_receipt_links_receipt_id_target_type_target_id_key" ON "payment_receipt_links"("receipt_id", "target_type", "target_id");
CREATE INDEX "payment_receipt_links_organization_id_target_type_target_id_idx" ON "payment_receipt_links"("organization_id", "target_type", "target_id");
CREATE INDEX "payment_receipt_links_created_by_id_idx" ON "payment_receipt_links"("created_by_id");

ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_receipt_links" ADD CONSTRAINT "payment_receipt_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_receipt_links" ADD CONSTRAINT "payment_receipt_links_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_receipt_links" ADD CONSTRAINT "payment_receipt_links_org_receipt_fkey" FOREIGN KEY ("organization_id", "receipt_id") REFERENCES "payment_receipts"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_storage_key_check"
  CHECK ("storage_key" LIKE "organization_id"::text || '/payment-receipts/%');

ALTER TABLE "payment_receipts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_receipts"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

ALTER TABLE "payment_receipt_links" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_receipt_links"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );
