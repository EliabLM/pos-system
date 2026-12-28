-- #26, read only. Run BEFORE deploying the migration 20261207010000: every count
-- must be 0, otherwise a row points across organizations and the composite FK
-- would reject it. Do not delete or rewrite rows without the user's decision.
--
--   psql "<owner url>" -X -f pos-system-server/scripts/db/tenant-preflight.sql
\set ON_ERROR_STOP on
SELECT 'sales.store_id' AS referencia, count(*) AS filas_cruzadas
FROM sales c JOIN stores r ON r.id = c.store_id
WHERE r.organization_id <> c.organization_id
UNION ALL
SELECT 'sales.customer_id' AS referencia, count(*) AS filas_cruzadas
FROM sales c JOIN customers r ON r.id = c.customer_id
WHERE r.organization_id <> c.organization_id
UNION ALL
SELECT 'sales.seller_id' AS referencia, count(*) AS filas_cruzadas
FROM sales c JOIN sellers r ON r.id = c.seller_id
WHERE r.organization_id <> c.organization_id
UNION ALL
SELECT 'sales.shift_id' AS referencia, count(*) AS filas_cruzadas
FROM sales c JOIN cash_shifts r ON r.id = c.shift_id
WHERE r.organization_id <> c.organization_id
UNION ALL
SELECT 'sale_items.product_id' AS referencia, count(*) AS filas_cruzadas
FROM sale_items c JOIN sales p ON p.id = c.sale_id JOIN products r ON r.id = c.product_id
WHERE r.organization_id <> p.organization_id
UNION ALL
SELECT 'sale_items.unit_measure_id' AS referencia, count(*) AS filas_cruzadas
FROM sale_items c JOIN sales p ON p.id = c.sale_id JOIN unit_measures r ON r.id = c.unit_measure_id
WHERE r.organization_id <> p.organization_id
UNION ALL
SELECT 'sale_payments.payment_method_id' AS referencia, count(*) AS filas_cruzadas
FROM sale_payments c JOIN sales p ON p.id = c.sale_id JOIN payment_methods r ON r.id = c.payment_method_id
WHERE r.organization_id <> p.organization_id
UNION ALL
SELECT 'sale_payments.shift_id' AS referencia, count(*) AS filas_cruzadas
FROM sale_payments c JOIN sales p ON p.id = c.sale_id JOIN cash_shifts r ON r.id = c.shift_id
WHERE r.organization_id <> p.organization_id
UNION ALL
SELECT 'purchases.supplier_id' AS referencia, count(*) AS filas_cruzadas
FROM purchases c JOIN suppliers r ON r.id = c.supplier_id
WHERE r.organization_id <> c.organization_id
UNION ALL
SELECT 'purchase_items.product_id' AS referencia, count(*) AS filas_cruzadas
FROM purchase_items c JOIN purchases p ON p.id = c.purchase_id JOIN products r ON r.id = c.product_id
WHERE r.organization_id <> p.organization_id
UNION ALL
SELECT 'stock_movements.product_id' AS referencia, count(*) AS filas_cruzadas
FROM stock_movements c JOIN products r ON r.id = c.product_id
WHERE r.organization_id <> c.organization_id
UNION ALL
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
