-- CC-POS-52 (#101): the backfill of 20261204000000_cash_shifts created one
-- closed shift per sale ("Turno histórico (migración)"). This migration merges
-- them into one closed shift per caja, responsible user and jornada (the
-- calendar day in America/Bogota, the only time zone the app runs in). It runs
-- over databases that already applied that migration (production) and over new
-- ones, so both end with the same data; 20261204000000 is left untouched.
--
-- Only the migration's own shifts are touched: CLOSED, note 'Turno histórico
-- (migración)', opened and closed by the same user, with no cash movements.
-- The merged shift opens at the first sale and closes at the last one, base 0
-- and counted/expected/difference 0 (no arqueo is invented).
--
-- A closed shift and the sales/payments of a closed shift are immutable (ADR
-- 0001), enforced by triggers. They are switched off only inside this
-- transaction, to re-point the historical rows, and switched on again.
ALTER TABLE "cash_shifts" DISABLE TRIGGER cash_shifts_reject_closed_update;
ALTER TABLE "sales" DISABLE TRIGGER sales_shift_must_be_open;
ALTER TABLE "sale_payments" DISABLE TRIGGER sale_payments_shift_must_be_open;

CREATE TEMPORARY TABLE "shift_merge" ON COMMIT DROP AS
SELECT
  sh."id" AS "old_id",
  first_value(sh."id") OVER (
    PARTITION BY sh."organization_id", sh."cash_register_id", sh."opened_by_id",
                 (sh."opened_at" AT TIME ZONE 'America/Bogota')::date
    ORDER BY sh."opened_at", sh."id"
  ) AS "keep_id"
FROM "cash_shifts" sh
WHERE sh."status" = 'CLOSED'
  AND sh."closing_note" = 'Turno histórico (migración)'
  AND sh."closed_by_id" = sh."opened_by_id"
  AND NOT EXISTS (SELECT 1 FROM "cash_movements" m WHERE m."shift_id" = sh."id");

UPDATE "sales" s SET "shift_id" = m."keep_id"
FROM "shift_merge" m WHERE s."shift_id" = m."old_id";

UPDATE "sale_payments" p SET "shift_id" = m."keep_id"
FROM "shift_merge" m WHERE p."shift_id" = m."old_id";

UPDATE "cash_shifts" k SET
  "opened_at" = agg."opened_at",
  "closed_at" = agg."closed_at"
FROM (
  SELECT m."keep_id", min(sh."opened_at") AS "opened_at", max(sh."closed_at") AS "closed_at"
  FROM "shift_merge" m JOIN "cash_shifts" sh ON sh."id" IN (m."keep_id", m."old_id")
  GROUP BY m."keep_id"
) agg
WHERE k."id" = agg."keep_id";

DELETE FROM "cash_shifts" sh USING "shift_merge" m
WHERE sh."id" = m."old_id" AND m."old_id" <> m."keep_id";

ALTER TABLE "cash_shifts" ENABLE TRIGGER cash_shifts_reject_closed_update;
ALTER TABLE "sales" ENABLE TRIGGER sales_shift_must_be_open;
ALTER TABLE "sale_payments" ENABLE TRIGGER sale_payments_shift_must_be_open;
