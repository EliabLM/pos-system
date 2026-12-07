-- Database roles for tenant isolation (#26). Cluster-scoped, so they do NOT go
-- in a Prisma migration. Idempotent: run it as superuser on each database, again
-- to rotate a password.
--
--   POS_APP_PASSWORD=... POS_MIGRATOR_PASSWORD=... \
--     psql "<superuser url>" -X -f pos-system-server/scripts/db/rls-roles.sql
--
-- Passwords come from the environment so they stay out of the process list.
--
-- pos_migrator  owns the schema; only `prisma migrate deploy` (and the seed of
--               disposable databases) connects with it. The owner bypasses RLS.
-- pos_app       what the applications connect with: no DDL, not an owner, no
--               BYPASSRLS, so the tenant_isolation policies apply to it.
\set ON_ERROR_STOP on
\getenv pos_app_password POS_APP_PASSWORD
\getenv pos_migrator_password POS_MIGRATOR_PASSWORD
\if :{?pos_app_password}
\else
  \warn 'Falta POS_APP_PASSWORD'
  \quit
\endif
\if :{?pos_migrator_password}
\else
  \warn 'Falta POS_MIGRATOR_PASSWORD'
  \quit
\endif

BEGIN;

SELECT format('CREATE ROLE %I', name)
FROM (VALUES ('pos_app'), ('pos_migrator')) AS wanted(name)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = wanted.name) \gexec

ALTER ROLE pos_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  PASSWORD :'pos_app_password';
ALTER ROLE pos_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  PASSWORD :'pos_migrator_password';

-- Hand the public schema and everything in it to the migrator, so later
-- migrations can alter objects that another role created.
ALTER SCHEMA public OWNER TO pos_migrator;

SELECT format('ALTER %s %s OWNER TO pos_migrator',
              CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END,
              c.oid::regclass)
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
  -- Sequences owned by a column follow their table.
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype IN ('a', 'i', 'e'))
\gexec

SELECT format('ALTER TYPE %s OWNER TO pos_migrator', t.oid::regtype)
FROM pg_type t
WHERE t.typnamespace = 'public'::regnamespace
  AND t.typtype IN ('e', 'd')
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e')
\gexec

SELECT format('ALTER ROUTINE %s OWNER TO pos_migrator', p.oid::regprocedure)
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
\gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO pos_app, pos_migrator', current_database()) \gexec

GRANT USAGE ON SCHEMA public TO pos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO pos_app;
-- Tables created by later migrations get the same grants.
ALTER DEFAULT PRIVILEGES FOR ROLE pos_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pos_app;
ALTER DEFAULT PRIVILEGES FOR ROLE pos_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO pos_app;

-- The migration history is not application data.
SELECT 'REVOKE ALL ON TABLE public._prisma_migrations FROM pos_app'
WHERE to_regclass('public._prisma_migrations') IS NOT NULL \gexec

COMMIT;
