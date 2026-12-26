CREATE TABLE "email_quotas" (
    "day" DATE NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "cap_reached_at" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_quotas_pkey" PRIMARY KEY ("day")
);

ALTER TABLE "email_quotas" ADD CONSTRAINT "email_quotas_sent_check" CHECK ("sent" >= 0);
