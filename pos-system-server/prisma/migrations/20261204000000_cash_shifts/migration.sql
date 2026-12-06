-- CC-POS-39 (#77): turnos de caja (GLOSSARY.md). Toda venta y todo pago
-- pertenecen al turno donde se registran; un turno cerrado no se modifica
-- (ADR 0001). At most one OPEN shift per caja and per person, enforced by
-- partial unique indexes so two simultaneous openings cannot both win.

CREATE TYPE "cash_shift_status" AS ENUM ('OPEN', 'CLOSED');

CREATE TABLE "cash_shifts" (
  "id"               UUID              NOT NULL DEFAULT uuidv7(),
  "organization_id"  UUID              NOT NULL,
  "cash_register_id" UUID              NOT NULL,
  "opened_by_id"     UUID              NOT NULL,
  "opened_at"        TIMESTAMPTZ       NOT NULL DEFAULT now(),
  "base"             DECIMAL(12, 2)    NOT NULL,
  "proposed_base"    DECIMAL(12, 2),
  "base_difference"  DECIMAL(12, 2),
  "status"           "cash_shift_status" NOT NULL DEFAULT 'OPEN',
  "closed_by_id"     UUID,
  "closed_at"        TIMESTAMPTZ,
  "counted_cash"     DECIMAL(12, 2),
  "expected_cash"    DECIMAL(12, 2),
  "difference"       DECIMAL(12, 2),
  "closing_note"     TEXT,
  "forced"           BOOLEAN           NOT NULL DEFAULT false,
  "created_at"       TIMESTAMPTZ       NOT NULL DEFAULT now(),
  "updated_at"       TIMESTAMPTZ       NOT NULL DEFAULT now(),
  CONSTRAINT "cash_shifts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cash_shifts_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_shifts_cash_register_id_fkey" FOREIGN KEY ("cash_register_id")
    REFERENCES "cash_registers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_shifts_opened_by_id_fkey" FOREIGN KEY ("opened_by_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_shifts_closed_by_id_fkey" FOREIGN KEY ("closed_by_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_shifts_base_check" CHECK ("base" >= 0),
  CONSTRAINT "cash_shifts_counted_cash_check" CHECK ("counted_cash" IS NULL OR "counted_cash" >= 0)
);

-- One OPEN shift per caja and one OPEN shift per person.
CREATE UNIQUE INDEX "cash_shifts_one_open_per_register"
  ON "cash_shifts"("cash_register_id") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "cash_shifts_one_open_per_user"
  ON "cash_shifts"("opened_by_id") WHERE "status" = 'OPEN';
CREATE INDEX "cash_shifts_organization_id_status_opened_at_idx"
  ON "cash_shifts"("organization_id", "status", "opened_at");
CREATE INDEX "cash_shifts_cash_register_id_idx" ON "cash_shifts"("cash_register_id");
CREATE INDEX "cash_shifts_opened_by_id_idx" ON "cash_shifts"("opened_by_id");

CREATE TRIGGER cash_shifts_set_updated_at
  BEFORE UPDATE ON "cash_shifts" FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "cash_shifts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "cash_shifts"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

-- A CLOSED shift doesn't change again (ADR 0001).
CREATE FUNCTION cash_shifts_reject_closed_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'El turno % está cerrado y no admite cambios', OLD."id";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_shifts_reject_closed_update
  BEFORE UPDATE ON "cash_shifts" FOR EACH ROW EXECUTE FUNCTION cash_shifts_reject_closed_update();

-- Attach existing sales and payments to historical CLOSED shifts (CC-POS-52,
-- #101). There is no production data yet; this keeps local and CI databases
-- consistent when the migration runs over an already seeded database.
--
-- Criterion: one closed shift per caja, responsible user and jornada (the
-- calendar day in America/Bogota, the only time zone the app runs in; see
-- pos-system-client/src/lib/time.ts), not one per sale, so the per-caja report
-- of a migrated database is not chopped into one-sale shifts. The caja is the
-- store's first register (a "Caja principal" is created for a store that has
-- none). Each shift opens at its first sale and closes at its last one, with
-- base 0 and counted/expected/difference 0: the money of those days was never
-- counted, so no arqueo is invented.
ALTER TABLE "sales" ADD COLUMN "shift_id" UUID;
ALTER TABLE "sale_payments" ADD COLUMN "shift_id" UUID;

INSERT INTO "cash_registers" ("organization_id", "store_id", "name", "updated_at")
SELECT DISTINCT s."organization_id", s."store_id", 'Caja principal', now()
FROM "sales" s
WHERE NOT EXISTS (SELECT 1 FROM "cash_registers" r WHERE r."store_id" = s."store_id");

CREATE TEMPORARY TABLE "historical_shifts" ON COMMIT DROP AS
SELECT
  uuidv7() AS "shift_id",
  g."organization_id",
  g."store_id",
  g."user_id",
  g."day",
  g."opened_at",
  g."closed_at",
  (
    SELECT r."id" FROM "cash_registers" r
    WHERE r."store_id" = g."store_id"
    ORDER BY r."is_deleted", r."created_at", r."id"
    LIMIT 1
  ) AS "cash_register_id"
FROM (
  SELECT
    "organization_id", "store_id", "user_id",
    ("sale_date" AT TIME ZONE 'America/Bogota')::date AS "day",
    min("sale_date") AS "opened_at",
    max("sale_date") AS "closed_at"
  FROM "sales"
  GROUP BY "organization_id", "store_id", "user_id",
           ("sale_date" AT TIME ZONE 'America/Bogota')::date
) g;

INSERT INTO "cash_shifts" (
  "id", "organization_id", "cash_register_id", "opened_by_id", "opened_at",
  "base", "status", "closed_by_id", "closed_at", "counted_cash",
  "expected_cash", "difference", "closing_note"
)
SELECT
  "shift_id", "organization_id", "cash_register_id", "user_id", "opened_at",
  0, 'CLOSED', "user_id", "closed_at", 0, 0, 0,
  'Turno histórico (migración)'
FROM "historical_shifts";

UPDATE "sales" s SET "shift_id" = h."shift_id"
FROM "historical_shifts" h
WHERE s."organization_id" = h."organization_id"
  AND s."store_id" = h."store_id"
  AND s."user_id" = h."user_id"
  AND (s."sale_date" AT TIME ZONE 'America/Bogota')::date = h."day";

UPDATE "sale_payments" p SET "shift_id" = s."shift_id"
FROM "sales" s
WHERE p."sale_id" = s."id";

ALTER TABLE "sales" ALTER COLUMN "shift_id" SET NOT NULL;
ALTER TABLE "sales"
  ADD CONSTRAINT "sales_shift_id_fkey" FOREIGN KEY ("shift_id")
  REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "sales_shift_id_idx" ON "sales"("shift_id");

ALTER TABLE "sale_payments" ALTER COLUMN "shift_id" SET NOT NULL;
ALTER TABLE "sale_payments"
  ADD CONSTRAINT "sale_payments_shift_id_fkey" FOREIGN KEY ("shift_id")
  REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "sale_payments_shift_id_idx" ON "sale_payments"("shift_id");

-- Created after the backfill: historical rows live in CLOSED shifts.
CREATE FUNCTION sales_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
BEGIN
  SELECT "status" INTO shift_status FROM "cash_shifts" WHERE "id" = NEW."shift_id";
  IF shift_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'El turno % está cerrado y no admite ventas', NEW."shift_id";
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION sale_payments_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
BEGIN
  SELECT "status" INTO shift_status FROM "cash_shifts" WHERE "id" = NEW."shift_id";
  IF shift_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'El turno % está cerrado y no admite pagos', NEW."shift_id";
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION sale_items_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
BEGIN
  SELECT cs."status" INTO shift_status
  FROM "sales" s JOIN "cash_shifts" cs ON cs."id" = s."shift_id"
  WHERE s."id" = NEW."sale_id";
  IF shift_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'El turno de la venta % está cerrado', NEW."sale_id";
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER sales_shift_must_be_open
  BEFORE INSERT OR UPDATE ON "sales" FOR EACH ROW EXECUTE FUNCTION sales_shift_must_be_open();
CREATE TRIGGER sale_payments_shift_must_be_open
  BEFORE INSERT OR UPDATE ON "sale_payments" FOR EACH ROW EXECUTE FUNCTION sale_payments_shift_must_be_open();
CREATE TRIGGER sale_items_shift_must_be_open
  BEFORE INSERT OR UPDATE ON "sale_items" FOR EACH ROW EXECUTE FUNCTION sale_items_shift_must_be_open();
