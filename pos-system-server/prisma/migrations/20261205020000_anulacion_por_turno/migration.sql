-- CC-POS-42 (#80): anular una venta de un turno cerrado (ADR 0001). El turno
-- cerrado no cambia: la anulación solo marca la venta (status, cancelled_at,
-- notes) y la devolución del efectivo se registra en el turno abierto de quien
-- la entrega, como movimiento REFUND ligado a la venta.

ALTER TABLE "sales" ADD COLUMN "cancelled_at" TIMESTAMPTZ;
-- Relleno de las ventas ya anuladas. El trigger sales_shift_must_be_open (CC-POS-41)
-- rechaza cualquier cambio en ventas de turnos cerrados, así que se apaga solo
-- para este UPDATE. En turnos cerrados la fecha no pasa del cierre: así no
-- quedan como "Anulada después del cierre".
ALTER TABLE "sales" DISABLE TRIGGER "sales_shift_must_be_open";
UPDATE "sales" s
SET "cancelled_at" = LEAST(s."updated_at", COALESCE(cs."closed_at", s."updated_at"))
FROM "cash_shifts" cs
WHERE cs."id" = s."shift_id" AND s."status" = 'CANCELLED';
ALTER TABLE "sales" ENABLE TRIGGER "sales_shift_must_be_open";

ALTER TABLE "cash_movements" ADD COLUMN "sale_id" UUID;
ALTER TABLE "cash_movements"
  ADD CONSTRAINT "cash_movements_sale_id_fkey" FOREIGN KEY ("sale_id")
  REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "cash_movements_sale_id_idx" ON "cash_movements"("sale_id");
-- Una devolución siempre nombra su venta, y los demás movimientos no.
ALTER TABLE "cash_movements"
  ADD CONSTRAINT "cash_movements_refund_sale_check"
  CHECK (("type" = 'REFUND') = ("sale_id" IS NOT NULL));
-- Una venta se devuelve una sola vez.
CREATE UNIQUE INDEX "cash_movements_refund_sale_id_key"
  ON "cash_movements"("sale_id") WHERE "type" = 'REFUND';

-- Una venta de un turno cerrado solo admite pasar a CANCELLED (y registrar
-- cuándo y el motivo en las notas); nada más cambia (ADR 0001). Reemplaza la
-- versión de CC-POS-41, que además deja pasar el cambio de estado de pago.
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

  RAISE EXCEPTION 'El turno % está cerrado y no admite ventas', NEW."shift_id";
END $$;
