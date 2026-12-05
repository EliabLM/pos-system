-- CC-POS-40 (#78): retiros e ingresos de efectivo dentro de un turno
-- (GLOSSARY.md). Son aditivos: no cambian tablas ni datos existentes. RLS
-- queda habilitado (no forzado), igual que el resto de tablas de tenant; la
-- migración corre como owner.

CREATE TYPE "cash_movement_type" AS ENUM ('WITHDRAWAL', 'DEPOSIT');

CREATE TABLE "cash_movements" (
  "id"              UUID                NOT NULL DEFAULT uuidv7(),
  "organization_id" UUID                NOT NULL,
  "shift_id"        UUID                NOT NULL,
  "type"            "cash_movement_type" NOT NULL,
  "amount"          DECIMAL(12, 2)      NOT NULL,
  "reason"          TEXT                NOT NULL,
  "created_by_id"   UUID                NOT NULL,
  "created_at"      TIMESTAMPTZ         NOT NULL DEFAULT now(),
  CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cash_movements_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_shift_id_fkey" FOREIGN KEY ("shift_id")
    REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "cash_movements_reason_check" CHECK (char_length(btrim("reason")) > 0)
);

CREATE INDEX "cash_movements_organization_id_shift_id_created_at_idx"
  ON "cash_movements"("organization_id", "shift_id", "created_at");
CREATE INDEX "cash_movements_shift_id_idx" ON "cash_movements"("shift_id");
CREATE INDEX "cash_movements_created_by_id_idx" ON "cash_movements"("created_by_id");

ALTER TABLE "cash_movements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "cash_movements"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );

-- Un turno cerrado no admite movimientos nuevos ni cambios (ADR 0001).
CREATE FUNCTION cash_movements_shift_must_be_open() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift_status "cash_shift_status";
  shift_organization UUID;
BEGIN
  SELECT "status", "organization_id" INTO shift_status, shift_organization
  FROM "cash_shifts" WHERE "id" = NEW."shift_id";

  IF shift_organization IS NULL THEN
    RAISE EXCEPTION 'El turno % no existe', NEW."shift_id";
  END IF;
  IF NEW."organization_id" <> shift_organization THEN
    RAISE EXCEPTION 'El movimiento no pertenece a la organización del turno';
  END IF;
  IF shift_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'El turno % está cerrado y no admite movimientos', NEW."shift_id";
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER cash_movements_shift_must_be_open
  BEFORE INSERT OR UPDATE ON "cash_movements"
  FOR EACH ROW EXECUTE FUNCTION cash_movements_shift_must_be_open();
