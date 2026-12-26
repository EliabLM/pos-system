CREATE TYPE "email_stop_reason" AS ENUM ('BOUNCE', 'COMPLAINT', 'SUPPRESSED');

ALTER TABLE "users" ADD COLUMN "email_stopped_at" TIMESTAMPTZ,
ADD COLUMN "email_stop_reason" "email_stop_reason";

ALTER TABLE "users" ADD CONSTRAINT "users_email_stop_check" CHECK (("email_stopped_at" IS NULL) = ("email_stop_reason" IS NULL));
