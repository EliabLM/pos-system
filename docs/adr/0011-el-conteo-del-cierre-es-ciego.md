# El conteo del cierre es ciego y queda fijo

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #307, #308 y #309; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** turnos en `packages/core/src/adapters/prisma/` (`shift-*.ts`, `shifts.ts`), y todo lo que muestre datos de un turno en la API, la web, la app y el asistente.

Quien cierra la caja cuenta el efectivo sin saber cuánto debería haber. Si lo supiera, podría escribir ese número y el descuadre no aparecería nunca. El efectivo esperado y la diferencia se conocen solo cuando el conteo ya quedó guardado.

## Consecuencias

- Ninguna respuesta sobre un turno abierto trae el efectivo esperado: ni el resumen, ni el estado del turno para el asistente. Un retiro que lo supera se rechaza **sin decir el monto**.
- Solo un turno cerrado tiene reporte. Sin cierre no hay arqueo, y el reporte revelaría el esperado.
- El cierre va en dos pasos. El conteo pasa el turno a en cierre con sus montos fijos; después solo se agrega la nota, obligatoria si hay descuadre. Un error no se recuenta.
- El cierre forzado no recuenta un turno en cierre, y si el propietario hizo el conteo la marca de forzado se queda aunque el responsable agregue la nota. Si falta la nota en un turno abierto, la transacción deshace también el conteo.
- Quien no es propietario recibe la misma respuesta al forzar cualquier turno, exista o no: la comprobación va antes de buscarlo.
- La base de la apertura es lo que la persona contó. Lo contado en el último cierre de esa caja es una referencia, y la diferencia queda guardada con su signo.
