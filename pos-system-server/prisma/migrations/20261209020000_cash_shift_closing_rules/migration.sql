-- #307: reglas del turno «En cierre» (GLOSSARY.md, ADR 0001). Es aditiva: no
-- borra ni modifica datos. El conteo queda fijo y el turno ya no admite ventas,
-- pagos, movimientos ni anulaciones que muevan su efectivo.

-- Un turno en cierre sigue ocupando su caja y a su responsable. Los índices
-- anteriores (solo OPEN) se conservan; estos los amplían a todo turno sin cerrar.
CREATE UNIQUE INDEX "cash_shifts_one_unclosed_per_register"
  ON "cash_shifts"("cash_register_id") WHERE "status" <> 'CLOSED';
CREATE UNIQUE INDEX "cash_shifts_one_unclosed_per_user"
  ON "cash_shifts"("opened_by_id") WHERE "status" <> 'CLOSED';

ALTER TABLE "cash_shifts"
  ADD CONSTRAINT "cash_shifts_closing_has_count_check"
  CHECK (
    "status" <> 'CLOSING'
    OR ("counted_cash" IS NOT NULL AND "expected_cash" IS NOT NULL AND "difference" IS NOT NULL)
  );

-- Un turno cerrado no cambia; uno en cierre solo puede pasar a cerrado, sin
-- tocar la base ni el conteo.
CREATE OR REPLACE FUNCTION cash_shifts_reject_closed_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'El turno % está cerrado y no admite cambios', OLD."id";
  END IF;
  IF OLD."status" = 'CLOSING' AND (
    NEW."status" <> 'CLOSED'
    OR (to_jsonb(NEW) - 'status' - 'closed_by_id' - 'closed_at' - 'closing_note' - 'forced' - 'updated_at')
      IS DISTINCT FROM
       (to_jsonb(OLD) - 'status' - 'closed_by_id' - 'closed_at' - 'closing_note' - 'forced' - 'updated_at')
  ) THEN
    RAISE EXCEPTION 'Este turno está en cierre: el conteo quedó fijo y solo se puede cerrar';
  END IF;
  RETURN NEW;
END $$;

-- Las funciones que siguen leen el turno con FOR SHARE: si en ese momento se
-- está registrando su conteo, esperan a que termine y ven el estado nuevo. Sin
-- el bloqueo, una venta simultánea entraría en un turno ya contado.

CREATE OR REPLACE FUNCTION sales_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
  old_shift_status "cash_shift_status";
BEGIN
  SELECT "status" INTO shift_status FROM "cash_shifts" WHERE "id" = NEW."shift_id" FOR SHARE;
  -- A sale of a closed (or closing) shift never moves to another shift, even to an open one.
  IF TG_OP = 'UPDATE' AND NEW."shift_id" IS DISTINCT FROM OLD."shift_id" THEN
    SELECT "status" INTO old_shift_status FROM "cash_shifts" WHERE "id" = OLD."shift_id" FOR SHARE;
    IF old_shift_status = 'CLOSING' THEN
      RAISE EXCEPTION 'Este turno está en cierre y la venta no puede cambiar de turno';
    END IF;
    IF old_shift_status IS DISTINCT FROM 'OPEN' THEN
      RAISE EXCEPTION 'La venta pertenece al turno cerrado % y no puede cambiar de turno', OLD."shift_id";
    END IF;
  END IF;

  -- Cancelling a sale takes its cash out of the shift that collected it: not
  -- while that shift is closing, whichever shift the sale belongs to.
  IF TG_OP = 'UPDATE' AND OLD."status" <> 'CANCELLED' AND NEW."status" = 'CANCELLED' THEN
    PERFORM 1
    FROM "sale_payments" p
    JOIN "payment_methods" m ON m."id" = p."payment_method_id"
    JOIN "cash_shifts" s ON s."id" = p."shift_id"
    WHERE p."sale_id" = NEW."id" AND NOT p."is_deleted" AND m."type" = 'CASH' AND s."status" = 'CLOSING'
    FOR SHARE OF s;
    IF FOUND THEN
      RAISE EXCEPTION 'Este turno está en cierre y no admite anulaciones que muevan su efectivo';
    END IF;
  END IF;

  IF shift_status IS NOT DISTINCT FROM 'OPEN' THEN
    RETURN NEW;
  END IF;

  -- Settling or reopening a credit sale (abonos, CC-POS-41).
  IF TG_OP = 'UPDATE'
     AND NEW."shift_id" = OLD."shift_id"
     AND OLD."status" IN ('PAID', 'PENDING', 'OVERDUE')
     AND NEW."status" IN ('PAID', 'PENDING', 'OVERDUE')
     AND (to_jsonb(NEW) - 'status' - 'paid_date' - 'updated_at')
       = (to_jsonb(OLD) - 'status' - 'paid_date' - 'updated_at') THEN
    RETURN NEW;
  END IF;

  -- Cancelling it (CC-POS-42): the refund goes to an open shift.
  IF TG_OP = 'UPDATE'
     AND NEW."shift_id" = OLD."shift_id"
     AND OLD."status" <> 'CANCELLED'
     AND NEW."status" = 'CANCELLED'
     AND NEW."cancelled_at" IS NOT NULL
     AND (to_jsonb(NEW) - 'status' - 'paid_date' - 'cancelled_at' - 'notes' - 'updated_at')
       = (to_jsonb(OLD) - 'status' - 'paid_date' - 'cancelled_at' - 'notes' - 'updated_at') THEN
    RETURN NEW;
  END IF;

  IF shift_status = 'CLOSING' THEN
    RAISE EXCEPTION 'Este turno está en cierre y no admite ventas';
  END IF;
  RAISE EXCEPTION 'El turno % está cerrado y no admite ventas', NEW."shift_id";
END $$;

CREATE OR REPLACE FUNCTION sale_payments_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
BEGIN
  SELECT "status" INTO shift_status FROM "cash_shifts" WHERE "id" = NEW."shift_id" FOR SHARE;
  IF shift_status = 'CLOSING' THEN
    RAISE EXCEPTION 'Este turno está en cierre y no admite pagos';
  END IF;
  IF shift_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'El turno % está cerrado y no admite pagos', NEW."shift_id";
  END IF;
  -- A payment of a closing shift does not move to another one either.
  IF TG_OP = 'UPDATE' AND NEW."shift_id" IS DISTINCT FROM OLD."shift_id" THEN
    PERFORM 1 FROM "cash_shifts" WHERE "id" = OLD."shift_id" AND "status" = 'CLOSING' FOR SHARE;
    IF FOUND THEN
      RAISE EXCEPTION 'Este turno está en cierre y no admite pagos';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION sale_items_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
BEGIN
  SELECT cs."status" INTO shift_status
  FROM "sales" s JOIN "cash_shifts" cs ON cs."id" = s."shift_id"
  WHERE s."id" = NEW."sale_id"
  FOR SHARE OF cs;
  IF shift_status = 'CLOSING' THEN
    RAISE EXCEPTION 'Este turno está en cierre y no admite ventas';
  END IF;
  IF shift_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'El turno de la venta % está cerrado', NEW."sale_id";
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION cash_movements_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
  shift_organization UUID;
BEGIN
  SELECT "status", "organization_id" INTO shift_status, shift_organization
  FROM "cash_shifts" WHERE "id" = NEW."shift_id" FOR SHARE;

  IF shift_organization IS NULL THEN
    RAISE EXCEPTION 'El turno % no existe', NEW."shift_id";
  END IF;
  IF NEW."organization_id" <> shift_organization THEN
    RAISE EXCEPTION 'El movimiento no pertenece a la organización del turno';
  END IF;
  IF shift_status = 'CLOSING' THEN
    RAISE EXCEPTION 'Este turno está en cierre y no admite movimientos';
  END IF;
  IF shift_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'El turno % está cerrado y no admite movimientos', NEW."shift_id";
  END IF;
  RETURN NEW;
END $$;
