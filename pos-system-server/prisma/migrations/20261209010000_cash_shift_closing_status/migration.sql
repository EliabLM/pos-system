-- #307: estado «En cierre» entre abierto y cerrado. Solo añade el valor al
-- enum; no toca filas, así que los turnos abiertos siguen abiertos. Va en su
-- propia migración porque PostgreSQL no deja usar un valor nuevo de un enum en
-- la misma transacción que lo crea.
ALTER TYPE "cash_shift_status" ADD VALUE 'CLOSING' BEFORE 'CLOSED';
