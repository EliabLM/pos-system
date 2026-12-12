# La app conserva el intento mientras no sabe si algo se guardó

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada desde #305; escrita aquí en la limpieza de comentarios (#435, spec #424).
> **Aplica a:** las escrituras de `pos-system-app/src/features/` y sus formularios.

La clave de un intento ([0003](./0003-idempotencia-de-las-escrituras.md)) vive en el componente que llama a `useIdempotentMutation`. Si ese componente se desmonta, la clave se pierde y repetir es otro intento, que puede guardar dos veces.

## El componente no se desmonta por un refresco

- En Turno, Vender, el detalle de producto y el de compra, un refresco que falla deja en pantalla el formulario a medias.
- El formulario de abono se queda con «Reintentar» aunque la venta o el turno, vueltos a leer, digan que ya no hay nada que hacer. En ese reintento no se comprueba el saldo, que puede contar ya ese abono: la API responde lo que guardó.
- El hook vive por encima de lo que la persona puede cerrar: en el editor de stock (uno para Entrada y otro para Ajuste), no en el formulario; en el detalle de la compra, no en el botón «Recibir».

No cubre todo: un formulario que la pantalla quita, por ejemplo porque el turno cambió de estado o la persona salió, pierde su clave.

## Otros datos son otro intento

Al cambiar lo escrito se borra el error y «Reintentar», y un envío con datos distintos lleva otra clave.

**Excepción: la Entrada y el Ajuste.** Mientras no se sepa si se guardaron, la cantidad y la nota quedan bloqueadas, porque otra clave podría sumar las unidades dos veces. Solo se puede reintentar o descartar, y descartar vuelve a leer el stock. Las demás escrituras no se bloquean ([#486](https://github.com/EliabLM/pos-system/issues/486)).

Una venta aprobada por el propietario sin stock se reintenta con la misma petición, no con el formulario vuelto a armar, para que lleve su clave.

## Qué se vuelve a leer y qué se dice

- Tras una Entrada, un Ajuste o una recepción de compra, si no se sabe si se guardó no se vuelve a leer nada: la pantalla ofrece reintentar y el fallo se dice una vez. Las demás escrituras con clave vuelven a leer con cualquier respuesta, o sin ella.
- Un rechazo se sigue leyendo aunque al volver a leer desaparezca el botón: en la venta pendiente (otra persona pudo decidirla) y en la compra (dejó de estar pendiente).
