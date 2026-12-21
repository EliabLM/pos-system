# El administrador ve lo que puede vender, y nunca el costo

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #291, #293, #295, #349, #358 y #451; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `products.ts`, `catalogs.ts`, `stores.ts`, `business-config.ts`, `users.ts`, `shift-history.ts` y `audit-queries.ts` en `packages/core/src/adapters/prisma/`; `cash-registers.ts` del mismo sitio, la pantalla de Cajas de la web y, en `pos-system-client/src/actions/`, las ventas (`sale.include.ts`), los clientes, las compras, los proveedores y los movimientos de stock.

Un administrador lee los productos sin el costo, sin compras y sin movimientos de stock. Los lee con un `select` explícito (`adminProductSelect` en la web; `listSelect` y `detailSelect`, que piden el costo solo para el propietario, en la API): una columna nueva de `Product` no le llega hasta que alguien la añada ahí. Cambiarlo por un `include` o por quitar campos al final volvería a exponer lo que se agregue después.

## Qué más ve

- En los catálogos, solo lo activo, pida el estado que pida; la excepción son las cajas: por la API puede pedir también las inactivas de su tienda (`status`), como las ve en la pantalla de Cajas de la web (#652). De las tiendas y las cajas, solo su tienda y las cajas de ella; sin tienda asignada, ninguna. En la web, `getStore` con otra tienda responde que no existe.
- En la lista de cajas (`listCashRegisters`), una caja cuenta como activa solo si su tienda también lo está. Las de una tienda borrada no salen para nadie.
- De los turnos, el historial y el reporte solo de los que abrió.
- De la configuración del negocio, solo el giro: las ventas y los productos dependen de él.
- Los clientes los lee y los crea, porque los registra al vender. En la web, las últimas ventas de cada uno, su historial y sus cifras son del propietario, que también es el único que los edita, desactiva o borra desde ahí.
- De Usuarios, solo su propia ficha.
- Las compras, los proveedores y los movimientos de stock son del propietario, también leerlos.
- La auditoría es del propietario: el administrador lleva una tienda y no supervisa la organización. Los reportes también son solo suyos.

En la web, el producto dentro de una venta de `saleInclude` no lleva el costo para ningún rol, tampoco para el propietario (#113): usa `adminProductSelect`, porque las ventas llegan a cualquier miembro. Un reporte que necesita el costo lo consulta aparte.

**Excepciones de catálogos y cajas, todas en la web:**

- `findCategories`, `findBrands` y `findUnitMeasures` muestran también lo inactivo a cualquier miembro.
- `findCashRegisters` le muestra también las cajas inactivas de su tienda, y sin tienda asignada responde 403 en vez de una lista vacía.

Por eso la pantalla de Cajas muestra una lectura fallida de las cajas como error con reintento, y no como una lista vacía.

## Consecuencias

- En lo que es solo del propietario, el núcleo comprueba el rol aunque la entrada ya lo haya hecho: la regla vale para quien lo llame.
