# La app conserva el intento mientras no sabe si algo se guardó

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada desde #305; escrita aquí en la limpieza de comentarios (#435, spec #424).
> **Aplica a:** las escrituras de `pos-system-app/src/features/` y sus formularios.

La clave de un intento ([0003](./0003-idempotencia-de-las-escrituras.md)) vive en el componente que llama a `useIdempotentMutation`. Si ese componente se desmonta, la clave se pierde y repetir es otro intento, que puede guardar dos veces.

## El componente no se desmonta por un refresco

- En Turno, Vender, el detalle de producto y el de compra, un refresco que falla deja en pantalla el formulario a medias.
- El formulario de abono se queda con «Reintentar» aunque la venta o el turno, vueltos a leer, digan que ya no hay nada que hacer. En ese reintento no se comprueba el saldo, que puede contar ya ese abono: la API responde lo que guardó.
- El hook vive por encima de lo que la persona puede cerrar: en la pantalla de registro de stock, una sola para Entrada, Salida y Ajuste; en el detalle de la compra, no en el botón «Recibir».
- Cada cierre forzado tiene su formulario: empezar el de otra caja no quita el que está a medias.

No cubre todo: un formulario que la pantalla quita porque el turno cambió de estado, la sesión se venció o el teléfono cerró la app pierde su clave.

## Mientras hay duda, los datos quedan bloqueados

Si se pudiera corregir un dato, el envío llevaría otra clave y podría guardar por segunda vez la venta, el dinero o las unidades ([#486](https://github.com/EliabLM/pos-system/issues/486)). Por eso `useIdempotentMutation` guarda la duda (`inDoubt`) y los formularios con datos se bloquean desde que se envían hasta que se sabe qué pasó: venta, solicitud de aprobación, abono, anulación, retiro o ingreso, apertura, los dos pasos del cierre (también el forzado), Entrada, Salida y Ajuste. `InDoubt` ofrece dos salidas:

- **Reintentar** repite la misma petición, no el formulario vuelto a armar, para que lleve su clave. También en la venta que el propietario aprueba sin stock.
- **Descartar** vuelve a leer lo que dice si se guardó (las ventas, la venta, el turno o el stock) y solo entonces suelta la clave y deja escribir. Si esa lectura falla, el formulario sigue bloqueado. Por eso la regla de lint `pos-app/reread-throws` (`scripts/lint/reread.mjs`, #708) rechaza en la app una relectura que se traga el error, y desde #715 también un `reread(...).catch(...)` o un `try/catch` que no relanza alrededor de `await reread(...)`, esté en la función que esté: se usa `reread()` de `app-session` o `refetchQueries` con `{ throwOnError: true }`, y a `reread` se le pasa una función cuyo nombre empiece por `reread` o escrita ahí mismo. Lo que la regla no ve: un `reread()` guardado en una variable o pasado a otra función antes de esperarlo dentro de un `try`, un `catch` en otra función que recibe la promesa, una relectura que delega en otra función con otro nombre, o una consulta que no está en la caché y por eso no se lee.

Después de descartar, los mismos datos son otro intento, con otra clave. Conservar la anterior haría que una segunda venta igual, pero real, recibiera la respuesta de la primera y quedara sin registrar.

La duda se acaba con una respuesta de la API que no sea 5xx, con una excepción: 401, 403 y 429 pueden salir antes de mirar la clave, así que en un reintento no dicen nada del primer envío y la duda sigue. En un primer envío son un rechazo como cualquier otro.

Un rechazo (4xx) deja corregir los datos, y un envío con datos distintos lleva otra clave.

**No se bloquean** las escrituras sin datos que corregir: recibir una compra, retirar, aprobar o rechazar una venta pendiente y desconectar un asistente. Repetirlas con otra clave no guarda dos veces, porque la API rechaza la segunda. El precio y la foto de un producto no llevan clave ([0003](./0003-idempotencia-de-las-escrituras.md)). El alta de un producto (#638) tampoco: sin respuesta conserva lo escrito, ofrece «Reintentar», avisa que sin SKU ni código de barras puede quedar repetido y pide confirmar antes de salir. El aviso y la confirmación siguen aunque se editen los datos, hasta una respuesta que aclare la duda.

## Salir avisa

Con un formulario bloqueado, volver atrás desde el detalle de una venta o de un producto, o desde el registro de stock, pide confirmar (`useLeaveWarning`). También cerrar sesión y «Cerrar turno», que quitan formularios que siguen vivos en las pestañas (`warnBeforeLeaving`). Cambiar de pestaña no avisa, porque no los quita.

## Qué se vuelve a leer y qué se dice

- Tras una Entrada, una Salida, un Ajuste o una recepción de compra, si no se sabe si se guardó no se vuelve a leer nada: la pantalla ofrece reintentar y el fallo se dice una vez. Las demás escrituras con clave vuelven a leer con cualquier respuesta, o sin ella.
- Un rechazo se sigue leyendo aunque al volver a leer desaparezca el botón: en la venta pendiente (otra persona pudo decidirla) y en la compra (dejó de estar pendiente).
