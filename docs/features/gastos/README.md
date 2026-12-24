# Gastos

Lo que el negocio paga por operar y que no es mercancía para vender (GLOSSARY.md: «Gasto»). Lo maneja solo el propietario y no pasa por la caja ni por un turno ([ADR 0063](../../adr/0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)). Spec #573.

## Qué hay (#579, #574, #575 y #576)

- **Web:** «Gastos» en el menú, después de Compras, con la etiqueta «Nuevo»; el administrador no lo ve. Abre en los gastos de hoy (día de Colombia) con el recuadro «Total de hoy». En el PC es una tabla y en el teléfono son tarjetas; cada gasto muestra fecha, categoría, monto, medio de pago, tienda («Todo el negocio» si no tiene) y nota. «Registrar gasto» abre un diálogo con fecha (hoy por defecto, sin fechas futuras), monto, categoría (solo activas), medio de pago (sin crédito), tienda («Todo el negocio» por defecto) y nota.
- **Editar y borrar (#574):** en el PC, cada fila tiene un menú «⋯» con Editar y Borrar. En el celular se toca la tarjeta para editar y Borrar está dentro de Editar. Editar abre el mismo diálogo de registrar, con los datos del gasto y el botón Borrar; borrar pide confirmación y avisa que queda en la Auditoría. El borrado es lógico: el gasto deja de verse y de contar en la lista y en el total, pero el registro queda en la base.
- **Filtros (#575):** sobre la lista hay tres filtros que se combinan: el período (el mismo selector de los reportes, con «Desde» y «Hasta» propios y atajos como Hoy o Este mes), la categoría y la tienda. La categoría lista también las desactivadas, marcadas «(desactivada)», para ver gastos viejos. La tienda ofrece «Todas las tiendas», «Todo el negocio (sin tienda)» y cada tienda. El recuadro dice «Total de hoy» sin filtros y «Total de lo filtrado» con ellos, y «Quitar filtros» vuelve a hoy. Los filtros viven en la URL (`?from=…&to=…&category=…&store=…`, `store=none` es todo el negocio) y se omite lo que es el valor por defecto; una URL con valores que no sirven abre en hoy.
- **Núcleo:** `@pos/core/expenses`: `recordExpense`, `updateExpense`, `deleteExpense`, `listExpenses` (por cursor, con el total y la cantidad de lo filtrado) y `listExpenseCategories`. Las server actions de `actions/expense/` y las rutas de la API llaman a estas funciones.
- **API:** `GET /api/v1/expenses` (filtros `from`, `to`, `categoryId` y `storeId`, que acepta `none` para los gastos sin tienda; 422 si `from` es posterior a `to`; responde `data`, `pageInfo` y `summary`), `POST /api/v1/expenses` con `Idempotency-Key`, `PATCH /api/v1/expenses/{id}` (lo que se envía; 200 con el gasto como quedó; 422 con un cuerpo vacío) y `DELETE /api/v1/expenses/{id}` (200 `{ id }`), ambos sin `Idempotency-Key` (404 si es borrado o de otra organización), y `/api/v1/expense-categories` (`GET` con `status`, y `POST`, `PATCH /{id}` y `DELETE /{id}` sin `Idempotency-Key`, #576) y las categorías en `POST`, `PATCH /{id}` y `DELETE /{id}` de `/api/v1/expense-categories`, sin `Idempotency-Key`. Solo el propietario: el administrador recibe 403.
- **Base:** tablas `expenses` y `expense_categories`, con RLS y llaves compuestas por organización. La lista inicial de categorías (Arriendo, Servicios públicos, Nómina, Transporte, Publicidad, Mantenimiento, Otros) se crea con el negocio y, para los que ya existían, con la migración `20261219000000_expenses`.

## En la app (#636, spec #623)

El propietario abre «Gastos» desde «Más», en el grupo «Tu negocio»; el administrador no la ve y, si llega a la ruta, vuelve al inicio sin pedir gastos. Usa los mismos endpoints de la web, sin cambios en la API: cifras, total y reglas salen de ella ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)).

- **Lista** (`/expenses`): abre en hoy, con «Total de hoy» (o «Total de lo filtrado») y la cantidad, agrupada por día, con «Cargar más». «Filtrar» abre una hoja con el período (Hoy, 7 días, Este mes, Mes pasado o un rango escrito DD/MM/AAAA), la categoría (también las desactivadas) y la tienda («Todo el negocio (sin tienda)» incluido); cada filtro activo sale como una etiqueta que se quita sola.
- **Detalle** (`/expenses/[id]`): los datos del gasto, «Editar» y «Borrar gasto». La API no tiene `GET /expenses/{id}`: el detalle usa el gasto que trae la lista.
- **Registrar y editar** (`/expenses/new`, `/expenses/edit/[id]`): pantalla completa. El monto se escribe a la colombiana y admite centavos ([ADR 0053](../../adr/0053-la-app-repite-lo-que-comparte-con-la-web.md)); la fecha, DD/MM/AAAA. Editar envía solo lo que cambió.
- **Si no se guarda:** el aviso sale arriba y lo escrito sigue. Si no se sabe si un gasto nuevo se guardó, los campos quedan bloqueados con «Reintentar» (misma `Idempotency-Key`) y «Descartar», que vuelve a leer la lista ([ADR 0051](../../adr/0051-la-app-conserva-el-intento-mientras-no-sabe-si-se-guardo.md)).
- **Borrar** pide confirmación. Un 404 al borrar se toma como borrado.
- **Categorías** (`/expenses/categories`, #637), con el botón «Categorías» arriba en Gastos: lista con las desactivadas marcadas, «Nueva categoría» arriba y, en «⋯» de cada una, Renombrar (en la misma fila), Desactivar o Activar y Borrar con confirmación. Usa los mismos endpoints de la web, con sus mensajes; si tiene gastos no se borra y se ofrece desactivarla. Sin `Idempotency-Key`: si no hay conexión, lo escrito sigue y la lista se vuelve a leer.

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

## Categorías de gasto (#576)

- **Web:** el botón «Categorías» de Gastos abre un diálogo (no es la «Categorías» de Parametrización, que es de productos) con la lista, las desactivadas marcadas, y por cada una Renombrar, Desactivar o Activar y Borrar. «Nueva categoría» agrega. En el celular los botones pasan a otra línea y el diálogo cabe en la pantalla.
- **Agregar:** el nombre se recorta, no puede ir vacío ni pasar de 100 caracteres y es único entre las categorías de la organización sin distinguir mayúsculas («Ya existe una categoría de gasto con ese nombre», 409). El nombre de una borrada se puede usar otra vez.
- **Renombrar** se ve también en los gastos viejos. Cambiar solo las mayúsculas del propio nombre se puede.
- **Desactivar** la saca de las que se escogen al registrar, pero sus gastos siguen en la lista, el filtro y los reportes; activarla la devuelve. Al editar un gasto con una categoría desactivada, el diálogo dice que la conserva.
- **Borrar** solo si no tiene gastos (los gastos borrados no cuentan): borrado lógico. Con gastos responde 409 («La categoría X tiene N gastos y no se puede borrar. Desactívala…») y la pantalla ofrece desactivarla.
- Cada cambio queda en la Auditoría en la misma transacción (`expense_category.created`, `.updated` y `.deleted`). Solo el propietario: el administrador recibe 403.
- Concurrencia: registrar un gasto bloquea su categoría con `FOR SHARE`; renombrar, desactivar y borrar, con `FOR UPDATE` ([ADR 0010](../../adr/0010-orden-fijo-de-los-bloqueos.md)). Un gasto nunca queda en una categoría recién borrada.
- La migración `20261219120000_expense_categories_unique_name_ci` cambia el índice del nombre a `lower(btrim(name))`.

## En los reportes

- **Pérdidas y ganancias (#577):** «Gastos de operación» suma los gastos del período por su fecha, con una línea por categoría (también las desactivadas) y una tarjeta con barras por categoría; la ganancia neta y el margen neto los descuentan. «Ver gastos» abre esta lista con el mismo rango (y la tienda, si hay una elegida). Con una tienda elegida cuentan solo sus gastos y sale la nota «No incluye los gastos generales del negocio»; con todas, todos. El Excel trae los gastos por período y por categoría. Ver [reportes](../reportes/README.md).
- **Entradas y salidas de dinero (#578, #771; antes Flujo de caja):** las salidas son los gastos del período por su fecha, en una línea aparte de los pagos a proveedores, por período y por medio de pago, y el neto es las entradas menos los gastos y los pagos a proveedores. Las compras, los retiros de caja, las devoluciones y las rebajas de proveedores no cuentan como salidas. Con una tienda elegida cuentan solo sus gastos, sin los pagos a proveedores, y sale la nota «No incluye los gastos generales del negocio ni los pagos a proveedores»; con todas, todos. La web agrega la tarjeta «Salidas por medio de pago» y el Excel las salidas por medio de pago. Ver [reportes](../reportes/README.md).
