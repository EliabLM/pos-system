# Las ventas se numeran por tienda y las compras por día

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #353 y las ventas; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `sales.ts`, `sale-queries.ts`, `stores.ts` y `purchases.ts` en `packages/core/src/adapters/prisma/`.

**Ventas.** El número sale de un contador en la tienda que se incrementa en un solo `UPDATE` dentro de la transacción de la venta. La fila de la tienda queda bloqueada hasta el final: las ventas se numeran en orden y una que se revierte no gasta número.

**Prefijo.** Lo fija el núcleo al crear la tienda (#510): se respeta el que llegue y, si no llega o llega en blanco, sale del nombre (minúsculas, sin tildes, guiones en vez de espacios, hasta 30 caracteres). De un nombre sin letras latinas ni números sale `tienda`, para que ninguna venta quede numerada `-000001`. Las tiendas creadas antes con el prefijo vacío no cambian.

**Compras.** El número (`COMP-AAAAMMDD-0001`) es el mayor del día más uno, calculado bajo un bloqueo `pg_advisory_xact_lock` de la organización. Es de la organización y no del día, así que serializa también dos días distintos. Si el hash de dos organizaciones coincide solo se esperan: la consulta sigue filtrando por la suya. Cuentan también las compras borradas, y la fecha se lee después de esperar, para que el día del número y el de la compra sean el mismo.

## Consecuencias

- El prefijo y el contador de una tienda no se editan después de crearla: el prefijo está en todos sus números de venta. `StoreChanges` no los tiene.
- El número de venta solo es único dentro de su tienda. Abrir una venta por su número exige la tienda (la búsqueda de la lista no), y si un administrador pide la de otra no se busca: la suya puede tener ese mismo número y se mostraría otra venta. El asistente pregunta de qué tienda es.
- Una tienda con ventas no se borra. Solo la web ofrece borrarla; la API la desactiva.
- El número de una compra puede pasar de 9999 en un día y el cálculo no usa enteros de tamaño fijo.
