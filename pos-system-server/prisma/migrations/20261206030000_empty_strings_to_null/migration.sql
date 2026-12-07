-- CC-POS-29 — Guardar como NULL los vacíos ya existentes en campos únicos.
--
-- Los formularios mandaban '' en los campos opcionales vacíos. Desde #48 y #52
-- el servidor ya guarda esos vacíos como NULL, pero las filas anteriores pueden
-- tener '' (o solo espacios) en columnas con índice único parcial por negocio
-- (20260820130000_soft_delete_partial_uniques). Un filtro "sin código" (IS NULL)
-- no las encuentra.
--
-- Solo se tocan filas cuyo valor, sin espacios, queda vacío. No se borra ninguna
-- fila ni se cambia ningún valor real. Es idempotente: la segunda corrida no
-- encuentra filas que cumplan el WHERE.
--
-- No hay "down": no se puede distinguir un '' original de un NULL ya existente,
-- y ambos significan "sin valor". Ver el PR para el plan de reversa.

UPDATE products  SET barcode  = NULL WHERE btrim(barcode)  = '';
UPDATE products  SET sku      = NULL WHERE btrim(sku)      = '';
UPDATE customers SET email    = NULL WHERE btrim(email)    = '';
UPDATE customers SET document = NULL WHERE btrim(document) = '';
UPDATE suppliers SET tax_id   = NULL WHERE btrim(tax_id)   = '';
UPDATE suppliers SET email    = NULL WHERE btrim(email)    = '';
