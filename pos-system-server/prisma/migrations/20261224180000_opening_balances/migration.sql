CREATE TYPE "purchase_kind" AS ENUM ('PURCHASE', 'OPENING_BALANCE');

ALTER TABLE "purchases"
  ADD COLUMN "kind" "purchase_kind" NOT NULL DEFAULT 'PURCHASE',
  ADD COLUMN "owed_marked_at" TIMESTAMPTZ;

ALTER TABLE "purchases" ADD CONSTRAINT "purchases_opening_balance_check" CHECK (
  "kind" = 'PURCHASE' OR ("status" = 'RECEIVED' AND "payments_tracked" AND "owed_marked_at" IS NULL)
);

ALTER TABLE "purchases" ADD CONSTRAINT "purchases_owed_marked_check" CHECK (
  "owed_marked_at" IS NULL OR ("status" = 'RECEIVED' AND "payments_tracked")
);
