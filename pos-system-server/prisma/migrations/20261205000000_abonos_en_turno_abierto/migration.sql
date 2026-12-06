-- CC-POS-41 (#79): an abono is collected in the shift where the money enters,
-- which can be a different one from the sale's. Settling a credit sale (or
-- reopening it by deleting an abono) updates only the sale's settlement state
-- (status, paid_date), so that update must pass even when the sale's own shift
-- is closed. Everything else about a sale of a closed shift stays immutable
-- (ADR 0001), and a sale is never cancelled or created this way.
CREATE OR REPLACE FUNCTION sales_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
  old_shift_status "cash_shift_status";
BEGIN
  SELECT "status" INTO shift_status FROM "cash_shifts" WHERE "id" = NEW."shift_id";
  -- A sale of a closed shift never moves to another shift, even to an open one.
  IF TG_OP = 'UPDATE' AND NEW."shift_id" IS DISTINCT FROM OLD."shift_id" THEN
    SELECT "status" INTO old_shift_status FROM "cash_shifts" WHERE "id" = OLD."shift_id";
    IF old_shift_status IS DISTINCT FROM 'OPEN' THEN
      RAISE EXCEPTION 'La venta pertenece al turno cerrado % y no puede cambiar de turno', OLD."shift_id";
    END IF;
  END IF;

  IF shift_status IS NOT DISTINCT FROM 'OPEN' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW."shift_id" = OLD."shift_id"
     AND OLD."status" IN ('PAID', 'PENDING', 'OVERDUE')
     AND NEW."status" IN ('PAID', 'PENDING', 'OVERDUE')
     AND (to_jsonb(NEW) - 'status' - 'paid_date' - 'updated_at')
       = (to_jsonb(OLD) - 'status' - 'paid_date' - 'updated_at') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'El turno % está cerrado y no admite ventas', NEW."shift_id";
END $$;
