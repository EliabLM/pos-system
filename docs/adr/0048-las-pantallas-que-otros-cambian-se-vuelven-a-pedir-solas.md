# Las pantallas que otros cambian se vuelven a pedir solas

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #227; escrita aquí en la limpieza de comentarios (#434, spec #424).
> **Aplica a:** `lib/refresh.ts` y los hooks de `pos-system-client/src/hooks/`.

Una caja vende y las demás pantallas siguen mostrando lo de antes. TanStack Query no lo sabe: la web vuelve a preguntar.

## Cada cierto tiempo

`liveQuery(tipo)` es la configuración de las consultas que se mantienen al día solas: el dashboard, las ventas pendientes, los productos, los movimientos de stock y el estado del inventario. Los intervalos están en `REFRESH_INTERVALS`, en un solo lugar. La venta pide el stock cada 15 segundos, más a menudo que el resto (30).

- Vuelve a pedir al volver a la pestaña y al reconectar, y se calla con la pestaña en segundo plano.
- Va **al final** del objeto de la consulta, para que ninguna opción de la consulta la pise. La aplicación apaga por defecto el refresco al volver a la pestaña (`app/providers`); `liveQuery` lo enciende.
- Lo que hay en caché se muestra enseguida y se vuelve a pedir al abrir la pantalla (`staleTime: 0`).

La auditoría y los asistentes conectados también llevan `staleTime: 0` sin intervalo: sus filas las escriben otras pantallas y un asistente se conecta desde fuera.

La hora que dice el dashboard («Actualizado hace …») es la del dato **más viejo** de las consultas en uso: así una que deja de actualizarse no queda escondida por las demás.

## Los reportes

Salvo el estado del inventario, los reportes no se piden cada cierto tiempo ni al volver a la pestaña. Se consideran frescos 5 minutos; los financieros, 10, porque esos datos cambian con menos frecuencia. La valorización es la excepción: es el stock de hoy y se vuelve a pedir al abrir la pantalla (`staleTime: 0`).

## Después de escribir

Una escritura invalida solo claves que alguna consulta usa: TanStack Query compara desde el principio de la clave, y una que no coincide con ninguna no hace nada (#483).

Registrar, modificar o eliminar un abono vuelve a pedir esa venta y la lista de ventas, no las demás ventas. Las actions de modificar y de eliminar responden el `saleId`; al registrar, la web ya lo tiene.

Algunas escrituras invalidan también lo de otras pantallas:

- Aprobar o rechazar una venta pendiente vuelve a pedir **todo**, porque aprobar cambia ventas, stock, movimientos y turnos.
- Cerrar un turno vuelve a pedir las ventas pendientes, porque el cierre las cancela ([0013](./0013-aprobar-una-venta-sin-stock.md)).
- Contar el cierre vuelve a pedir los turnos **también si falla**: otra persona pudo contarlo entre tanto.
- Cambiar una tienda vuelve a pedir las cajas, que muestran su tienda.
- Si una venta se rechaza por falta de stock, `useCreateSale` devuelve la invalidación de los productos: el carrito se ajusta solo cuando ya llegó el stock nuevo.
