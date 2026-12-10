-- #336 (spec #331): último uso de una conexión de asistente, para «Asistentes
-- conectados». Es aditiva: una columna que admite nulos (las conexiones que ya
-- existen no tienen uso registrado) y que Better Auth no escribe.
ALTER TABLE "oauth_consents" ADD COLUMN "last_used_at" TIMESTAMPTZ;
