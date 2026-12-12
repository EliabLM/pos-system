# Una lista que se vuelve a pedir no interrumpe a quien la mira

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #227 y #326; escrita aquí en la limpieza de comentarios (#431, spec #424).
> **Aplica a:** las tablas de ventas, productos y movimientos (`data-table.tsx` y `movements-data-table.tsx`), `pending-sales-card.tsx` y `new-sale-form.tsx` en `pos-system-client/src/app/dashboard/`; `useStickyPagination`, `lib/sale-cart.ts` y `quick-sale-dialog.tsx`.

La nueva venta, las ventas pendientes, los productos y los movimientos se vuelven a pedir solos (`liveQuery`, spec #227). La lista de ventas no, pero también cambia al cargar más o después de una escritura. Cada respuesta nueva no debe cerrar lo que la persona tiene abierto ni moverla de sitio.

## En las tablas de ventas, productos y movimientos

- **Las columnas se definen una vez** (`useMemo`). El detalle de una fila se abre desde sus acciones y vive en ellas. Con una función de celda nueva en cada dibujado, las acciones se montan otra vez y el detalle se cierra.
- **La página se conserva** (`autoResetPageIndex: false`). Se vuelve a la primera cuando cambian los filtros y a la última cuando la actual deja de existir. Productos y movimientos usan `useStickyPagination`; ventas hace lo mismo por su cuenta. Una lista sin filas también puede estar cargando: mientras no las tiene, el hook no recorta la página a la última.

## Ventas pendientes y nueva venta

- El diálogo de una venta pendiente muestra la versión más reciente de la que se abrió, buscada por id en la lista. Si ya no está, conserva la que se abrió.
- El carrito lee el stock del catálogo activo completo y no del resultado de la búsqueda, que esconde los demás productos: sus líneas perderían el aviso de stock. Sin texto de búsqueda, las dos lecturas son la misma consulta.

## El stock no cambia el carrito solo

Ampliado en la limpieza de comentarios (#434, spec #424).

- Mientras se arma la venta, las líneas que piden más que el último stock solo se marcan: la persona decide si baja la cantidad o quita la línea. Una sin stock conocido no se marca, y el cobro la comprueba igual.
- Cuando la venta rápida de un administrador se rechaza por stock, cada línea corta se baja a lo que queda y las que no tienen nada se quitan. Nunca se cobra sola: la persona confirma otra vez.

