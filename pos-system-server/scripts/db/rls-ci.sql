-- #26: catalog checks of tenant isolation. Run ONLY in the disposable pos_test CI
-- database (after migrate, rls-roles.sql and seed), connected as superuser.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'pos_test' THEN
 RAISE EXCEPTION 'RLS CI target rejected'; END IF; END $$;

-- Every table has RLS with its policy, except the global ones listed here. A new
-- table must get its tenant_isolation policy (or be declared global).
DO $$ DECLARE missing text; BEGIN
 SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO missing
 FROM pg_class c
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
   AND c.relname NOT IN ('users', 'sessions', 'accounts', 'verifications', 'legacy_id_map', '_prisma_migrations',
                          -- #332: the OAuth server of the assistant; consents and tokens have RLS.
                          'jwks', 'oauth_clients', 'oauth_resources', 'oauth_client_resources', 'oauth_client_assertions',
                          -- #817: the daily email counter is shared by every organization and holds no business data.
                          'email_quotas')
   AND NOT (c.relrowsecurity AND EXISTS (
     SELECT 1 FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.policyname = 'tenant_isolation'));
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'Tablas sin política de organización: %', missing; END IF;
END $$;
\echo 'RLS: todas las tablas de organización tienen política'

DO $$ BEGIN
 IF (SELECT rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname = 'pos_app')
    OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
               AND pg_has_role('pos_app', c.relowner, 'MEMBER'))
    OR has_schema_privilege('pos_app', 'public', 'CREATE')
    OR has_table_privilege('pos_app', 'public._prisma_migrations', 'SELECT')
    OR has_table_privilege('pos_app', 'public.sales', 'TRUNCATE')
 THEN RAISE EXCEPTION 'pos_app tiene privilegios de más'; END IF;
 IF (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = 'pos_migrator')
    OR (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.sales'::regclass) <> 'pos_migrator'
 THEN RAISE EXCEPTION 'pos_migrator no es el dueño sin superusuario'; END IF;
END $$;
\echo 'Roles: pos_app sin privilegios de dueño; pos_migrator es el dueño'

DO $$ BEGIN
 IF (SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND conname LIKE '%\_org\_%\_fkey'
     AND array_length(conkey, 1) = 2 AND convalidated) <> 33
 THEN RAISE EXCEPTION 'Faltan FK compuestas (organization_id, id)'; END IF;
END $$;
\echo 'FK compuestas: 33 presentes y validadas'

-- Without an organization the application role sees nothing, in any table.
BEGIN;
SET LOCAL ROLE pos_app;
DO $$ DECLARE t text; n bigint; BEGIN
 FOR t IN SELECT tablename FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation' LOOP
  EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
  IF n <> 0 THEN RAISE EXCEPTION 'Sin organización se ven % filas de %', n, t; END IF;
 END LOOP;
END $$;
ROLLBACK;
\echo 'pos_app sin organización: cero filas en todas las tablas protegidas'
\ir purchase-number-index-ci.sql
