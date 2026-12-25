CREATE TYPE "notice_kind" AS ENUM ('DUE_NOTICE');

CREATE TYPE "notice_delivery_status" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

CREATE TABLE "notice_deliveries" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "kind" "notice_kind" NOT NULL,
    "status" "notice_delivery_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ,
    "provider_id" TEXT,
    "sent_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "notice_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notice_deliveries_user_id_idx" ON "notice_deliveries"("user_id");
CREATE UNIQUE INDEX "notice_deliveries_organization_id_user_id_day_kind_key" ON "notice_deliveries"("organization_id", "user_id", "day", "kind");

ALTER TABLE "notice_deliveries" ADD CONSTRAINT "notice_deliveries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notice_deliveries" ADD CONSTRAINT "notice_deliveries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notice_deliveries" ADD CONSTRAINT "notice_deliveries_attempts_check" CHECK ("attempts" >= 0);

ALTER TABLE "notice_deliveries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notice_deliveries"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

CREATE TRIGGER notice_deliveries_set_updated_at BEFORE UPDATE ON "notice_deliveries"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
