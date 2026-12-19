# Gastos

Lo que el negocio paga por operar y que no es mercancía para vender (GLOSSARY.md: «Gasto»). Lo maneja solo el propietario y no pasa por la caja ni por un turno ([ADR 0063](../../adr/0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)). Spec #573.

## Qué hay (#579)

- **Web:** «Gastos» en el menú, después de Compras, con la etiqueta «Nuevo»; el administrador no lo ve. Abre en los gastos de hoy (día de Colombia) con el recuadro «Total de hoy». En el PC es una tabla y en el teléfono son tarjetas; cada gasto muestra fecha, categoría, monto, medio de pago, tienda («Todo el negocio» si no tiene) y nota. «Registrar gasto» abre un diálogo con fecha (hoy por defecto, sin fechas futuras), monto, categoría (solo activas), medio de pago (sin crédito), tienda («Todo el negocio» por defecto) y nota.
- **Núcleo:** `@pos/core/expenses`: `recordExpense`, `listExpenses` (por cursor, con el total y la cantidad de lo filtrado) y `listExpenseCategories`. Las server actions de `actions/expense/` y las rutas de la API llaman a estas funciones.
- **API:** `GET /api/v1/expenses` (filtros `from`, `to`, `categoryId`, `storeId`; responde `data`, `pageInfo` y `summary`), `POST /api/v1/expenses` con `Idempotency-Key` y `GET /api/v1/expense-categories` (`status`). Solo el propietario: el administrador recibe 403.
- **Base:** tablas `expenses` y `expense_categories`, con RLS y llaves compuestas por organización. La lista inicial de categorías (Arriendo, Servicios públicos, Nómina, Transporte, Publicidad, Mantenimiento, Otros) se crea con el negocio y, para los que ya existían, con la migración `20261219000000_expenses`.

## Reglas al registrar

| Regla | Mensaje |
| --- | --- |
| Monto mayor que cero, con dos decimales como mucho | «El monto debe ser mayor a 0» · «El monto admite como mucho dos decimales» |
| Fecha no futura en hora de Colombia | «La fecha del gasto no puede ser futura» |
| Medio de pago activo de la organización | «El medio de pago no existe o está inactivo» |
| Medio de pago que no sea de tipo crédito | «Un gasto no se paga a crédito» |
| Categoría de gasto activa de la organización | «La categoría de gasto no existe o está inactiva» |
| Tienda de la organización, o ninguna | «La tienda no existe» |

Cada registro deja `expense.created` en la Auditoría («Gasto registrado»), en la misma transacción.

## Pendiente

Editar y borrar (#574), filtros por fecha, categoría y tienda (#575), manejar las categorías (#576), Pérdidas y ganancias (#577) y Flujo de caja (#578).
