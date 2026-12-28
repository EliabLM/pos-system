-- #930, read only. Run AFTER the migration 20261228140000 (it reads
-- sale_payments.customer_opening_balance_id): every count must be 0, otherwise
-- a payment of an opening balance points across organizations. The checks of
-- tenant-preflight.sql join through sales and skip these payments.
--
--   psql "<owner url>" -X -f pos-system-server/scripts/db/tenant-preflight-saldo-inicial.sql
\set ON_ERROR_STOP on
SELECT 'sale_payments.customer_opening_balance_id' AS referencia, count(*) AS filas_cruzadas
FROM sale_payments c JOIN customer_opening_balances r ON r.id = c.customer_opening_balance_id
WHERE r.organization_id <> c.organization_id
UNION ALL
SELECT 'sale_payments.payment_method_id (saldo inicial)' AS referencia, count(*) AS filas_cruzadas
FROM sale_payments c JOIN payment_methods r ON r.id = c.payment_method_id
WHERE c.customer_opening_balance_id IS NOT NULL AND r.organization_id <> c.organization_id
UNION ALL
SELECT 'sale_payments.shift_id (saldo inicial)' AS referencia, count(*) AS filas_cruzadas
FROM sale_payments c JOIN cash_shifts r ON r.id = c.shift_id
WHERE c.customer_opening_balance_id IS NOT NULL AND r.organization_id <> c.organization_id
ORDER BY 1;
