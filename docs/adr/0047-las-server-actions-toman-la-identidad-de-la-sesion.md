# Las server actions no toman la identidad ni los totales de lo que manda el navegador

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#433, spec #424).
> **Aplica a:** `pos-system-client/src/actions/`.

Lo que llega a una server action lo escribe el navegador, así que puede traer cualquier cosa. La identidad y la organización salen del actor ([0016](./0016-el-actor-abre-el-aislamiento.md)), y los esquemas de entrada son `z.object`, que descarta lo que no declaran: un `organizationId`, un `userId` o un total agregados a la petición no llegan a Prisma. Cambiar uno de esos esquemas a uno que deje pasar lo desconocido abre ese camino.

La excepción es `closeShiftInputSchema`, que es estricto: un monto contado que llegue con la nota se rechaza en lugar de ignorarse ([0011](./0011-el-conteo-del-cierre-es-ciego.md)).

## La parte que recibe el actor no lleva `'use server'`

Las ventas, los abonos, las ventas pendientes y los turnos están partidos en dos:

- el archivo `*.actions.ts`, con `'use server'`, resuelve el actor de la sesión y delega;
- el archivo `*-transaction.ts`, sin `'use server'`, recibe el actor y el cliente de Prisma.

Recibir el cliente permite probar contra PostgreSQL real sin la sesión de Next. Si un `*-transaction.ts` ganara `'use server'`, sus funciones serían server actions y el actor llegaría como un parámetro del navegador.

## El dinero cruza como `number`

Un `Prisma.Decimal` no sobrevive el paso de una server action al navegador. `serializeDecimals` (`actions/utils.ts`) convierte a `number` los que encuentra a cualquier profundidad, y las actions lo aplican antes de devolver filas con montos.
