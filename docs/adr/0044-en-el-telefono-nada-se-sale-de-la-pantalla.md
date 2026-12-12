# En el teléfono nada de la web se sale de la pantalla ni se monta encima

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #165, #223 y #264; escrita aquí en la limpieza de comentarios (#432, spec #424).
> **Aplica a:** `pie-legend.tsx` y `table.tsx` en `pos-system-client/src/components/`, y `quick-sale-dialog.tsx`.

Varias formas que parecen un rodeo existen por el ancho del teléfono:

- **La leyenda de un gráfico de torta es HTML debajo del gráfico** (`PieLegend`). Las etiquetas dibujadas alrededor de la torta se cortan en pantallas angostas y se montan entre sí cuando las porciones son pequeñas.
- **El formulario de la venta rápida lleva `min-w-0`.** El diálogo es una rejilla, y sin eso una fila ancha lo hace salir de la pantalla. Por lo mismo, en el teléfono el vendedor va debajo del total: uno al lado del otro no caben.
- **El mensaje de una tabla vacía o cargando** (`TableMessageCell`) ocupa el ancho visible y se queda quieto al desplazar la tabla. Centrado en la celda, que mide toda la tabla, quedaba cortado.
