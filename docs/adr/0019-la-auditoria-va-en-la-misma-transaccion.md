# La auditoría se guarda en la misma transacción que el cambio

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #27, #334, #358, #394 y #402; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `audit.ts` en `packages/core/src/adapters/prisma/` y todo caso de uso que escribe un evento.

`audit()` recibe la transacción del cambio que registra: se guardan los dos o ninguno. Una fila de auditoría sin su cambio, o al revés, no sirve como prueba.

## Consecuencias

- Los eventos que ya ocurrieron fuera de nuestra transacción (las sesiones y las invitaciones son de Better Auth) usan `auditSafely()`: si la auditoría falla queda en el registro, y no convierte en error algo que salió bien. Las invitaciones reemplazadas hacen lo mismo con su propia transacción, porque necesitan un bloqueo ([0025](./0025-al-negocio-se-entra-por-invitacion.md)).
- El nombre del evento va en `metadata.event`. `action` es el valor más parecido del enum que ya existía, así que no se filtra por él para saber qué pasó.
- El canal (`WEB`, `APP` o `ASSISTANT` con el asistente) va en toda fila que cause la acción, también en las que escriben otros casos de uso. Se toma del actor, así que un actor armado a mano solo lo lleva si es de esa persona ([0013](./0013-aprobar-una-venta-sin-stock.md)).
- Desde #599 la venta, el abono, el turno y la caja dejan su registro por cualquier canal ([0065](./0065-toda-escritura-deja-su-registro-en-la-bitacora.md)): el asistente usa los mismos códigos con su canal, y los eventos `assistant.*` quedan solo en los registros viejos.
- La organización va vacía solo cuando inicia o cierra sesión alguien que todavía no tiene una.
