\set ON_ERROR_STOP on
\getenv clave POS_LECTURA_PASSWORD
SELECT format('CREATE ROLE pos_lectura LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS PASSWORD %L', :'clave')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pos_lectura') \gexec
ALTER ROLE pos_lectura SET default_transaction_read_only = on;
GRANT USAGE ON SCHEMA public TO pos_lectura;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO pos_lectura;
