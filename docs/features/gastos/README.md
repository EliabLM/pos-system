# Gastos

Lo que el negocio paga por operar y que no es mercancía para vender (GLOSSARY.md: «Gasto»). Lo maneja solo el propietario y no pasa por la caja ni por un turno ([ADR 0063](../../adr/0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)). Spec #573.

## Qué hay (#579, #574 y #575)

- **Web:** «Gastos» en el menú, después de Compras, con la etiqueta «Nuevo»; el administrador no lo ve. Abre en los gastos de hoy (día de Colombia) con el recuadro «Total de hoy». En el PC es una tabla y en el teléfono son tarjetas; cada gasto muestra fecha, categoría, monto, medio de pago, tienda («Todo el negocio» si no tiene) y nota. «Registrar gasto» abre un diálogo con fecha (hoy por defecto, sin fechas futuras), monto, categoría (solo activas), medio de pago (sin crédito), tienda («Todo el negocio» por defecto) y nota.
- **Editar y borrar (#574):** en el PC, cada fila tiene un menú «⋯» con Editar y Borrar. En el celular se toca la tarjeta para editar y Borrar está dentro de Editar. Editar abre el mismo diálogo de registrar, con los datos del gasto y el botón Borrar; borrar pide confirmación y avisa que queda en la Auditoría. El borrado es lógico: el gasto deja de verse y de contar en la lista y en el total, pero el registro queda en la base.
- **Filtros (#575):** sobre la lista hay tres filtros que se combinan: el período (el mismo selector de los reportes, con «Desde» y «Hasta» propios y atajos como Hoy o Este mes), la categoría y la tienda. La categoría lista también las desactivadas, marcadas «(desactivada)», para ver gastos viejos. La tienda ofrece «Todas las tiendas», «Todo el negocio (sin tienda)» y cada tienda. El recuadro dice «Total de hoy» sin filtros y «Total de lo filtrado» con ellos, y «Quitar filtros» vuelve a hoy. Los filtros viven en la URL (`?from=…&to=…&category=…&store=…`, `store=none` es todo el negocio) y se omite lo que es el valor por defecto; una URL con valores que no sirven abre en hoy.
- **Núcleo:** `@pos/core/expenses`: `recordExpense`, `updateExpense`, `deleteExpense`, `listExpenses` (por cursor, con el total y la cantidad de lo filtrado) y `listExpenseCategories`. Las server actions de `actions/expense/` y las rutas de la API llaman a estas funciones.
- **API:** `GET /api/v1/expenses` (filtros `from`, `to`, `categoryId` y `storeId`, que acepta `none` para los gastos sin tienda; 422 si `from` es posterior a `to`; responde `data`, `pageInfo` y `summary`), `POST /api/v1/expenses` con `Idempotency-Key`, `PATCH /api/v1/expenses/{id}` (lo que se envía; 200 con el gasto como quedó; 422 con un cuerpo vacío) y `DELETE /api/v1/expenses/{id}` (200 `{ id }`), ambos sin `Idempotency-Key` (404 si es borrado o de otra organización), y `GET /api/v1/expense-categories` (`status`). Solo el propietario: el administrador recibe 403.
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

## Reglas al editar y borrar

- Editar aplica las mismas reglas, pero solo a lo que cambia: un gasto con una categoría, un medio de pago o una tienda ya desactivados los conserva mientras no los cambies, y el diálogo lo avisa. Cambiarlos a uno inactivo se rechaza con los mismos mensajes de arriba.
- Un cambio que deja todo igual no escribe ni audita.
- `expense.updated` («Gasto modificado») guarda solo lo que cambió, con el valor anterior y el nuevo: fecha, monto, categoría, medio, tienda o nota. `expense.deleted` («Gasto borrado») guarda cómo estaba el gasto. Los dos van en la misma transacción.
- El gasto se bloquea con `FOR UPDATE` al editarlo o borrarlo: dos ediciones, o una edición y un borrado, a la vez se esperan. Borrar un gasto ya borrado, o editarlo, es 404.
- Solo el propietario: el administrador recibe 403.

## Pendiente

Manejar las categorías (#576), Pérdidas y ganancias (#577) y Flujo de caja (#578).
