# La app vuelve a preguntar sin borrar lo que está en pantalla

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#435, spec #424).
> **Aplica a:** las consultas y las pantallas de `pos-system-app/src/`.

La web, otra caja o el asistente cambian lo que la app muestra, y la red del celular se cae. La app vuelve a preguntar y no vacía la pantalla por eso. En la web lo cubre [0048](./0048-las-pantallas-que-otros-cambian-se-vuelven-a-pedir-solas.md).

## Cuándo pregunta

- Al volver a la app, porque `_layout.tsx` avisa a TanStack Query con `focusManager`. Así también se nota una sesión revocada.
- Inicio, además, cada vez que se vuelve a su pestaña, y sin repetir una petición que ya va en camino.
- Las ventas por aprobar y su contador, cada 15 segundos, como la venta de la web.
- Los asistentes conectados fijan `staleTime: 0`, aunque hoy es el valor por defecto, porque se conectan desde fuera. También se vuelven a leer si «Desconectar» falla: pudo desconectarse desde la web.
- Una consulta que no recibió respuesta se intenta una vez más. Una que la API rechazó no, porque la respuesta no cambia.

## Después de escribir

- Las invalidaciones no se esperan. Sin red el refresco reintenta, y el fallo de la escritura tiene que verse enseguida.
- Varias claves cuelgan unas de otras a propósito: el saldo de un cliente empieza como su detalle, para que un abono lea los dos, y el historial de turnos cuelga de `shift`, para que cualquier cambio de turno lo vuelva a leer.
- Aprobar o rechazar una venta pendiente vuelve a leer las pendientes, las ventas, los productos y el turno, también si la API se niega.
- Al recibir una compra, el stock nuevo se muestra solo en ese momento (después se habrá movido por otras cosas) y se consulta a la API: mientras tanto no se enseña la cifra guardada, que sería la de antes.

## Qué pasa si falla

- En Inicio, las listas, el historial de turnos y el turno actual, lo que ya se veía se queda y el error va encima. Cada sección reintenta lo suyo, con un botón que la nombra cuando hay otro «Reintentar» a la vista.
- El encabezado de una lista con campos se pasa como elemento y no como componente, para que los campos no pierdan el foco al redibujar.
- En Perfil, un error que responde la API (sin organización, acceso suspendido) oculta los datos de antes. Sin conexión se siguen viendo.
- El detalle de venta y el de venta pendiente, el saldo del cliente y los turnos sin cerrar dejan lo que había sin avisar.
- El detalle de cliente, el reporte de cierre y la apertura de turno cambian lo que había por el error ([#487](https://github.com/EliabLM/pos-system/issues/487)).
