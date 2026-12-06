-- CC-POS-42 (#80): tipo de movimiento de caja para la devolución. Va en su
-- propia migración porque PostgreSQL no deja usar un valor de enum recién
-- agregado dentro de la misma transacción.
ALTER TYPE "cash_movement_type" ADD VALUE 'REFUND';
