BEGIN;

CREATE TYPE "AuditTheme" AS ENUM ('SALES', 'CASH', 'INVENTORY', 'PURCHASES', 'EXPENSES', 'CATALOG', 'USERS', 'BUSINESS');

ALTER TABLE "audit_logs" ADD COLUMN "theme" "AuditTheme";

CREATE SEQUENCE "audit_logs_sequence_seq" AS BIGINT;

ALTER TABLE "audit_logs" ADD COLUMN "sequence" BIGINT;

ALTER SEQUENCE "audit_logs_sequence_seq" OWNED BY "audit_logs"."sequence";

ALTER TABLE "audit_logs" ALTER COLUMN "sequence" SET DEFAULT nextval('audit_logs_sequence_seq'::regclass);

CREATE UNIQUE INDEX "audit_logs_sequence_key" ON "audit_logs"("sequence");

CREATE INDEX "audit_logs_organization_id_sequence_idx" ON "audit_logs"("organization_id", "sequence");

COMMIT;
