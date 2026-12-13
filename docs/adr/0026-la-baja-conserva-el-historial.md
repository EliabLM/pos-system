# Una baja conserva el historial y se puede deshacer

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #75, #90, #336, #355 y #402; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `removeMember`, `softDeleteMember` y `restoreMember` de `packages/core/src/adapters/prisma/users.ts`, y los vendedores de `catalogs.ts` y `catalog-writes.ts`.

Dar de baja a una persona no borra filas de negocio. En una sola transacción:

- la persona y su membresía quedan marcadas como borradas;
- su vendedor propio se **desactiva, nunca se borra**: sus ventas conservan el vendedor y su nombre;
- se cierran todas sus sesiones. Se puede porque solo recibe una baja quien pertenece a una sola organización ([0024](./0024-una-persona-una-organizacion.md));
- se borran sus conexiones de asistente en la organización;
- queda en la auditoría.

Quien ya registró ventas o movimientos de stock no se puede dar de baja. Queda la opción de desactivarla. Ese conteo va con la fila de la persona bloqueada (`FOR UPDATE`). Vender, anular, enviar una venta para aprobación y aprobarla bloquean la misma fila (`FOR KEY SHARE`) antes de escribir y comprueban que la persona no esté dada de baja ([0010](./0010-orden-fijo-de-los-bloqueos.md)). Si coinciden, gana la primera:

- con la venta o la anulación guardada, la baja se rechaza y dice cuántas transacciones hay;
- con la baja guardada, la venta o la anulación se rechaza y no escribe nada.

Las Entradas, las Salidas, los Ajustes y la recepción de compras no toman ese bloqueo: solo los registra un propietario, y a un propietario no se le da de baja. La baja lo comprueba también con la fila bloqueada, por si la persona cambia de rol mientras tanto.

## Consecuencias

- La baja no mira las ventas pendientes de aprobación. La que dejó una persona dada de baja no se puede aprobar, porque sería una venta suya: el propietario la rechaza, o restaura a la persona y la aprueba.
- Restaurar devuelve la persona, la membresía y el mismo vendedor. **Los asistentes no vuelven**: por eso sus conexiones se borran en la baja, y la persona los conecta otra vez.
- El vendedor de una cuenta dada de baja no sale en ninguna lista de vendedores, ni siquiera en la de inactivos. Vuelve al restaurarla.
- Un vendedor con cuenta se administra desde Usuarios. Editarlo o borrarlo desde Vendedores se rechaza.
