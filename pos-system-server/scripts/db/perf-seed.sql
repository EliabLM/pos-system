-- Seed grande para medir listados y reportes (#28). SOLO bases desechables
-- (local o CI), después de `pnpm db:seed` del client: cuelga los datos del
-- turno ABIERTO del propietario demo (propietario@pos.test).
--
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f pos-system-server/scripts/db/perf-seed.sql
--
-- Volumen por defecto: 200 productos, 2 000 clientes, 10 000 ventas (~25 000
-- ítems, 10 000 pagos, ~25 000 movimientos) y 1 000 compras repartidas en el
-- último año. Cambia los números con -v ventas=50000, etc.

\if :{?ventas} \else \set ventas 10000 \endif
\if :{?clientes} \else \set clientes 2000 \endif
\if :{?productos} \else \set productos 200 \endif
\if :{?compras} \else \set compras 1000 \endif

BEGIN;

CREATE TEMP TABLE ctx ON COMMIT DROP AS
SELECT sh.id AS shift_id, cr.store_id, s.organization_id AS org_id, u.id AS user_id,
       (SELECT id FROM sellers WHERE organization_id = s.organization_id AND is_active AND NOT is_deleted ORDER BY id LIMIT 1) AS seller_id,
       (SELECT id FROM suppliers WHERE organization_id = s.organization_id AND NOT is_deleted ORDER BY id LIMIT 1) AS supplier_id
FROM users u
JOIN cash_shifts sh ON sh.opened_by_id = u.id AND sh.status = 'OPEN'
JOIN cash_registers cr ON cr.id = sh.cash_register_id
JOIN stores s ON s.id = cr.store_id
WHERE u.email = 'propietario@pos.test'
LIMIT 1;

DO $$ BEGIN
  IF (SELECT count(*) FROM ctx WHERE seller_id IS NOT NULL AND supplier_id IS NOT NULL) = 0 THEN
    RAISE EXCEPTION 'perf-seed: falta el turno abierto, vendedor o proveedor del propietario demo (corre pnpm db:seed antes)';
  END IF;
END $$;

INSERT INTO products (organization_id, name, sku, cost_price, sale_price, min_stock, current_stock, updated_at)
SELECT c.org_id, 'Perf producto ' || g, 'PERF-' || g, 1000 + (g % 50) * 100, 2000 + (g % 50) * 180, 5, 1000000, now()
FROM ctx c, generate_series(1, :productos) g;

INSERT INTO customers (organization_id, first_name, last_name, email, city, department, updated_at)
SELECT c.org_id, 'Cliente' || g, 'Perf', 'perf' || g || '@perf.test',
       (ARRAY['Bogotá', 'Medellín', 'Cali', 'Barranquilla'])[1 + g % 4], 'Perf', now()
FROM ctx c, generate_series(1, :clientes) g;

CREATE TEMP TABLE perf_products ON COMMIT DROP AS
SELECT row_number() OVER (ORDER BY id) AS n, id, sale_price, cost_price
FROM products WHERE sku LIKE 'PERF-%' AND organization_id = (SELECT org_id FROM ctx);
CREATE TEMP TABLE perf_customers ON COMMIT DROP AS
SELECT row_number() OVER (ORDER BY id) AS n, id
FROM customers WHERE email LIKE '%@perf.test' AND organization_id = (SELECT org_id FROM ctx);

-- Ventas: fecha repartida en los últimos 365 días; 1 de cada 3 sin cliente.
CREATE TEMP TABLE perf_sales ON COMMIT DROP AS
SELECT g, uuidv7() AS id,
       now() - (random() * interval '365 days') AS at,
       CASE WHEN g % 3 = 0 THEN NULL ELSE 1 + (g * 7) % :clientes END AS customer_n,
       1 + g % 4 AS lines
FROM generate_series(1, :ventas) g;

CREATE TEMP TABLE perf_items ON COMMIT DROP AS
SELECT s.id AS sale_id, s.at, p.id AS product_id, p.sale_price, p.cost_price, 1 + (s.g + l) % 3 AS qty
FROM perf_sales s
CROSS JOIN LATERAL generate_series(1, s.lines) l
JOIN perf_products p ON p.n = 1 + (s.g * 13 + l * 31) % :productos;

INSERT INTO sales (id, organization_id, store_id, sale_number, customer_id, user_id, seller_id, shift_id,
                   subtotal, total, status, sale_date, paid_date, created_at, updated_at)
SELECT s.id, c.org_id, c.store_id, 'PERF-' || lpad(s.g::text, 7, '0'), pc.id, c.user_id, c.seller_id, c.shift_id,
       t.total, t.total, 'PAID', s.at, s.at, s.at, s.at
FROM perf_sales s
CROSS JOIN ctx c
LEFT JOIN perf_customers pc ON pc.n = s.customer_n
JOIN (SELECT sale_id, sum(sale_price * qty) AS total FROM perf_items GROUP BY sale_id) t ON t.sale_id = s.id;

INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, unit_cost, subtotal, created_at, updated_at)
SELECT sale_id, product_id, qty, sale_price, cost_price, sale_price * qty, at, at FROM perf_items;

INSERT INTO sale_payments (sale_id, payment_method_id, shift_id, amount, payment_date, created_at, updated_at)
SELECT s.id,
       (SELECT id FROM payment_methods WHERE organization_id = c.org_id AND NOT is_deleted ORDER BY id OFFSET (hashtext(s.id::text) & 1) LIMIT 1),
       c.shift_id, s.total, s.sale_date, s.sale_date, s.sale_date
FROM sales s CROSS JOIN ctx c WHERE s.sale_number LIKE 'PERF-%';

INSERT INTO stock_movements (organization_id, product_id, store_id, type, quantity, previous_stock, new_stock,
                             reason, user_id, reference, created_at)
SELECT c.org_id, i.product_id, c.store_id, 'OUT', i.qty, 1000000, 1000000 - i.qty,
       'Venta perf', c.user_id, i.sale_id::text, i.at
FROM perf_items i CROSS JOIN ctx c;

CREATE TEMP TABLE perf_purchases ON COMMIT DROP AS
SELECT g, uuidv7() AS id, now() - (random() * interval '365 days') AS at
FROM generate_series(1, :compras) g;

INSERT INTO purchases (id, organization_id, supplier_id, purchase_number, total, status, purchase_date,
                       received_date, created_at, updated_at)
SELECT p.id, c.org_id, c.supplier_id, 'PERF-C-' || lpad(p.g::text, 6, '0'), 0,
       CASE WHEN p.g % 5 = 0 THEN 'PENDING'::purchase_status ELSE 'RECEIVED'::purchase_status END,
       p.at, CASE WHEN p.g % 5 = 0 THEN NULL ELSE p.at END, p.at, p.at
FROM perf_purchases p CROSS JOIN ctx c;

INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_price, subtotal, created_at, updated_at)
SELECT p.id, pp.id, 10, pp.cost_price, pp.cost_price * 10, p.at, p.at
FROM perf_purchases p
CROSS JOIN generate_series(1, 3) l
JOIN perf_products pp ON pp.n = 1 + (p.g * 17 + l * 5) % :productos;

UPDATE purchases p SET total = t.total
FROM (SELECT purchase_id, sum(subtotal) AS total FROM purchase_items GROUP BY purchase_id) t
WHERE t.purchase_id = p.id AND p.purchase_number LIKE 'PERF-C-%';

COMMIT;

ANALYZE;

SELECT (SELECT count(*) FROM sales) AS ventas, (SELECT count(*) FROM sale_items) AS items,
       (SELECT count(*) FROM stock_movements) AS movimientos, (SELECT count(*) FROM customers) AS clientes,
       (SELECT count(*) FROM purchases) AS compras;
