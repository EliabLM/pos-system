# Una baja conserva el historial y se puede deshacer

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #75, #90, #336, #355, #402 y #531; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `removeMember`, `softDeleteMember` y `restoreMember` de `packages/core/src/adapters/prisma/users.ts`, `openShift` de `shifts.ts`, y los vendedores de `catalogs.ts` y `catalog-writes.ts`.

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

## Con un turno sin cerrar no hay baja

Quien tiene un turno abierto o en cierre no se puede dar de baja: la baja responde con un conflicto, dice que primero hay que cerrar el turno y no cambia nada. Lo cierra la persona, o el propietario con el cierre forzado. La baja no lo cierra sola porque nadie habría contado el efectivo ([0011](./0011-el-conteo-del-cierre-es-ciego.md)). Sin esta regla la caja quedaría ocupada a nombre de una cuenta que ya no entra.

La baja busca el turno con la fila de la persona bloqueada, y abrir un turno toma el mismo bloqueo que vender. Si coinciden, gana la primera: con el turno abierto, la baja se rechaza; con la baja guardada, abrir el turno se rechaza. Vale igual desde la web, la API y el asistente, porque los tres abren el turno con `openShift`.

Si la persona tiene además ventas o movimientos, el mensaje es el de las transacciones: cerrar el turno no bastaría para darla de baja.

## Consecuencias

- La baja no mira las ventas pendientes de aprobación: cerrar el turno las cancela. Si quedó alguna de una baja anterior a la regla del turno, no se puede aprobar, porque sería una venta suya: el propietario la rechaza, o restaura a la persona y la aprueba.
- Las cuentas que se dieron de baja con un turno abierto antes de esta regla no se corrigen solas: el propietario cierra ese turno con el cierre forzado.
- Restaurar devuelve la persona, la membresía y el mismo vendedor. **Los asistentes no vuelven**: por eso sus conexiones se borran en la baja, y la persona los conecta otra vez.
- El vendedor de una cuenta dada de baja no sale en ninguna lista de vendedores, ni siquiera en la de inactivos. Vuelve al restaurarla.
- Un vendedor con cuenta se administra desde Usuarios. Editarlo o borrarlo desde Vendedores se rechaza.
