# La web y la app tienen las mismas funciones

> **Fecha:** 2026-12-19 · **Estado:** Aceptada para todo spec nuevo desde #595. El atraso de la app se cubre en #605.
> **Aplica a:** todo spec de POS, `pos-system-client/` y `pos-system-app/`.

La app nació para vender y operar la caja, y se quedó atrás: no tiene reportes, gastos ni configuración. En el grill del 19-dic, Eliab decidió que el propietario debe poder escoger si entra por la web o por la app y tener siempre todas las opciones.

## Decisión

- **La web y la app ofrecen la misma información y las mismas funciones** al Propietario y al Administrador, cada uno con lo que su rol permite.
- **Todo spec nuevo se hace en las dos a la vez.** Un spec no se cierra si falta una de las dos.
- Las dos son pantallas sobre el mismo núcleo y la misma API ([0002](./0002-nucleo-unico-con-dos-entradas.md)), así que una regla se escribe una sola vez. Lo que la app repite de la web sigue [0053](./0053-la-app-repite-lo-que-comparte-con-la-web.md).

## Opciones consideradas

- **La app solo para vender y la web para administrar:** descartada. Obliga al propietario a buscar un computador para revisar su negocio.
- **Llevar la app al día por partes, sin regla:** descartada. Así fue como se acumuló el atraso.

## Consecuencias

- Cada spec cuesta más, porque lleva dos pantallas.
- Lo que hoy le falta a la app se ordena en su propio spec (#605).
