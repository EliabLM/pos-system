# El administrador ve lo que puede vender, y nunca el costo

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #291, #293, #295, #349 y #358; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `products.ts`, `catalogs.ts`, `business-config.ts` y `audit-queries.ts` en `packages/core/src/adapters/prisma/`.

Un administrador lee los productos sin el costo, sin compras y sin movimientos de stock. Los lee con un `select` explícito (`adminProductSelect`): una columna nueva de `Product` no le llega hasta que alguien la añada ahí. Cambiarlo por un `include` o por quitar campos al final volvería a exponer lo que se agregue después.

## Qué más ve

- Solo lo activo, pida el estado que pida, y solo su tienda y las cajas de ella. Sin tienda asignada no ve ninguna.
- En la lista de cajas (`listCashRegisters`), una caja cuenta como activa solo si su tienda también lo está. Las de una tienda borrada no salen para nadie.
- De la configuración del negocio, solo el giro: las ventas y los productos dependen de él.
- La auditoría es del propietario: el administrador lleva una tienda y no supervisa la organización. Los reportes también son solo suyos.

**Excepción:** las listas de la web de categorías, marcas y unidades de medida (`findCategories`, `findBrands`, `findUnitMeasures`) muestran también las inactivas a cualquier miembro. Las de la API no.

## Consecuencias

- En lo que es solo del propietario, el núcleo comprueba el rol aunque la entrada ya lo haya hecho: la regla vale para quien lo llame.
