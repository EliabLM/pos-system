-- #305 (ADR 0003): claves de idempotencia de las escrituras de la API. Es
-- aditiva: crea una tabla nueva y no toca tablas ni datos existentes. RLS
-- habilitado con la política de organización, igual que el resto de tablas de
-- tenant; la migración corre como owner.

CREATE TABLE "idempotency_keys" (
  "id"              UUID        NOT NULL DEFAULT uuidv7(),
  "organization_id" UUID        NOT NULL,
  "user_id"         UUID        NOT NULL,
  "key"             UUID        NOT NULL,
  "request_hash"    TEXT        NOT NULL,
  "response_status" INTEGER,
  "response_body"   JSONB,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "idempotency_keys_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Una clave por organización y persona: dos peticiones con la misma clave se
-- esperan en este índice y la segunda repite la respuesta de la primera.
CREATE UNIQUE INDEX "idempotency_keys_organization_id_user_id_key_key"
  ON "idempotency_keys"("organization_id", "user_id", "key");
CREATE INDEX "idempotency_keys_user_id_idx" ON "idempotency_keys"("user_id");

ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "idempotency_keys"
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR NULLIF(current_setting('app.is_superadmin', true), '')::boolean
  );
