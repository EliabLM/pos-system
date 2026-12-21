# Los valores únicos se comprueban antes y los decide el índice

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #239, #348, #349 y #350; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `product-writes.ts`, `catalog-writes.ts`, `suppliers.ts`, `customers.ts`, `business-config.ts`, `stores.ts` y `cash-registers.ts` en `packages/core/src/adapters/prisma/`, `packages/core/src/domain/optional-text.ts` y `pos-system-client/src/actions/common.schemas.ts`.

Dos productos vivos de una organización no comparten SKU ni código de barras. La comprobación previa da un mensaje claro, pero dos guardados a la vez la pasan los dos. Entonces uno choca con el índice único, y ese error se traduce al mismo mensaje por el nombre del índice. Las unidades de medida, las claves de configuración, las tiendas y las cajas hacen lo mismo. El NIT de un proveedor también, pero si lo detiene el índice el mensaje es más general. Las categorías, las marcas, los medios de pago y los vendedores no comprueban antes: usan solo el índice.

## Cuidados

- **Un código de producto o un dato opcional de un proveedor en blanco se guarda como `null`.** Los formularios envían `''`, y dos filas con `''` chocarían en el índice.
- **Un dato opcional de un cliente en blanco también se guarda como `null`,** en el núcleo, lo escriba la web o la API. Sin eso, dos clientes sin correo o sin documento chocarían en su índice.
- **Al editar un producto o un proveedor se comprueba solo lo que cambia.** Un duplicado viejo, o una categoría que se borró, no impide corregir el resto.
- **El correo de un proveedor no tiene índice.** Solo lo cuida la comprobación previa, así que dos altas a la vez pueden repetirlo. Su NIT sí tiene.
- **El nombre de un vendedor es único solo entre los que no tienen cuenta:** dos administradores pueden llamarse igual.
- `product-writes.ts` y `catalog-writes.ts` reconocen el error de Prisma por su nombre, no con `instanceof`: importar la clase llevaría el runtime de Prisma a quien solo necesita las reglas.

## El precio

Editar el precio o el costo bloquea la fila del producto antes de leerlos. Los valores viejos que van a la auditoría son así los que esa edición reemplaza, aunque otra llegue a la vez. Si ninguno cambió no hay evento.

## Qué se puede borrar

El borrado es lógico: la fila se queda. Un producto con ventas o compras y un proveedor con compras no se borran: se desactivan. Una unidad de medida no se borra si un producto vivo la usa.
