-- CC-POS-24 — NIT único por negocio.
--
-- 1. Normaliza los NIT guardados con la misma regla que `normalizeNit`
--    (pos-system-client/src/lib/nit.ts): sin puntos ni espacios, guion antes
--    del dígito de verificación si lo trae (`900.123.456-7` → `900123456-7`).
-- 2. Si después de normalizar hay NIT repetidos entre negocios no borrados,
--    FALLA listando los negocios afectados, ANTES de cambiar nada: no se borra
--    ni se renombra ningún dato. Quien opera decide caso por caso (corrige o
--    borra el negocio sobrante) y vuelve a correr `prisma migrate deploy`.
-- 3. Crea el índice único parcial (mismo patrón de 20260820130000_soft_delete_partial_uniques;
--    Prisma no expresa índices parciales, por eso vive solo en SQL).
--    Un negocio borrado (is_deleted o deleted_at) no bloquea su NIT; los NIT
--    vacíos o nulos no cuentan.

-- Misma forma que normalizeNit: variantes del guion → '-', fuera espacios y puntos, '' → NULL.
CREATE FUNCTION pg_temp.normalize_nit(raw text) RETURNS text AS $$
  SELECT NULLIF(
    regexp_replace(
      regexp_replace(raw, '[‐-―−﹣－]', '-', 'g'),
      '[[:space:].]', '', 'g'),
    '')
$$ LANGUAGE sql IMMUTABLE;

DO $$
DECLARE
  affected text;
BEGIN
  SELECT string_agg(
           format('NIT %s: %s', nit_normalizado, detalle),
           E'\n' ORDER BY nit_normalizado)
    INTO affected
    FROM (
      SELECT pg_temp.normalize_nit(nit) AS nit_normalizado,
             string_agg(format('"%s" (id %s, NIT guardado "%s")', name, id, nit),
                        '; ' ORDER BY created_at, id) AS detalle
        FROM organizations
       WHERE is_deleted = false AND deleted_at IS NULL
         AND pg_temp.normalize_nit(nit) IS NOT NULL
       GROUP BY pg_temp.normalize_nit(nit)
      HAVING count(*) > 1
    ) dup;

  IF affected IS NOT NULL THEN
    RAISE EXCEPTION E'CC-POS-24: hay negocios activos con el mismo NIT; no se cambió nada. Resuélvelos a mano (corrige el NIT o borra el negocio sobrante) y vuelve a migrar:\n%', affected;
  END IF;
END
$$;

UPDATE organizations
   SET nit = pg_temp.normalize_nit(nit)
 WHERE nit IS DISTINCT FROM pg_temp.normalize_nit(nit);

CREATE UNIQUE INDEX "organizations_nit_key" ON "organizations"("nit")
  WHERE "is_deleted" = false AND "deleted_at" IS NULL AND "nit" IS NOT NULL;
