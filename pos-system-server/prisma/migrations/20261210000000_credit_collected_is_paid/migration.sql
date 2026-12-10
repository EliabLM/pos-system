-- #366: «vencida» se filtra por estado y fecha de vencimiento, así que una venta
-- a crédito siempre debe tener saldo. Las que se cobraron completas al crearlas
-- quedaron como PENDING: pasan a PAID, como ya hacía un abono que completa el
-- total. Solo cambia datos (status y paid_date), que el trigger
-- sales_shift_must_be_open permite también en turnos cerrados.
-- El medio de pago «Crédito» (ventas antiguas) no es dinero cobrado.
UPDATE "sales" s
SET "status" = 'PAID',
    "paid_date" = COALESCE(s."paid_date", c."last_payment")
FROM (
  SELECT p."sale_id", SUM(p."amount") AS "collected", MAX(p."payment_date") AS "last_payment"
  FROM "sale_payments" p
  JOIN "payment_methods" m ON m."id" = p."payment_method_id"
  WHERE NOT p."is_deleted" AND m."type" <> 'CREDIT'
  GROUP BY p."sale_id"
) c
WHERE c."sale_id" = s."id"
  AND s."status" IN ('PENDING', 'OVERDUE')
  AND s."total" > 0
  AND c."collected" >= s."total";
