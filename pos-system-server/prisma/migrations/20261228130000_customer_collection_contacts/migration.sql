CREATE TABLE "customer_collection_contacts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "opened_by_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_on" DATE NOT NULL,

    CONSTRAINT "customer_collection_contacts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "customer_collection_contacts_org_customer_day_idx" ON "customer_collection_contacts"("organization_id", "customer_id", "opened_on");
CREATE INDEX "customer_collection_contacts_opened_by_id_idx" ON "customer_collection_contacts"("opened_by_id");

ALTER TABLE "customer_collection_contacts" ADD CONSTRAINT "customer_collection_contacts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_collection_contacts" ADD CONSTRAINT "customer_collection_contacts_opened_by_id_fkey" FOREIGN KEY ("opened_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_collection_contacts" ADD CONSTRAINT "customer_collection_contacts_org_customer_fkey" FOREIGN KEY ("organization_id", "customer_id") REFERENCES "customers"("organization_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "customer_collection_contacts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "customer_collection_contacts"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );
