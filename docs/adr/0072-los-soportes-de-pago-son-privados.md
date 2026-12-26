# Los soportes de pago son privados

> **Fecha:** 2026-12-25 · **Estado:** Aceptada (spec #819). Implementada para los pagos a proveedores en la API, la web y la app (#824, #825, #826, #827) y para los préstamos y sus pagos en la API y la web (#834).
> **Aplica a:** pagos a proveedores, `@pos/core/images`, las rutas de imágenes de la API y la limpieza de imágenes huérfanas.

Un pago a proveedor va a poder llevar la foto del recibo firmado. Las imágenes de hoy son de productos y las abre cualquiera que tenga su enlace ([0005](./0005-imagenes-en-object-storage-servidas-por-la-api.md)). Un recibo lleva firmas y a veces cédulas o cuentas bancarias. En el grill del 25-dic con Eliab se decidió que no puede seguir esa regla.

## Decisión

- **Un soporte solo lo abre un propietario de esa organización, con sesión.** Lo sirve una ruta propia, sin caché compartida.
- **Usa el mismo bucket privado con una clave distinta**, que la ruta pública de imágenes rechaza.
- **Primero se guarda el pago y después la foto.** Con mala señal queda el pago sin foto, y se reintenta solo la foto. Es lo contrario de la foto de un producto ([0054](./0054-la-foto-de-un-producto-se-prepara-en-el-telefono.md)): aquí lo que no se puede perder es el pago.
- **Un archivo se puede enlazar a varios pagos solo en un pago repartido.** Un pago repartido crea uno por compra, y todos muestran el mismo recibo; enlazar una foto que ya está en otro soporte (otro pago, un préstamo o su pago) responde 422. El archivo se borra cuando nadie lo enlaza.
- **Borrar un pago conserva sus fotos**, que dejan de verse. El borrado del pago es lógico y su prueba también se guarda.

## Opciones consideradas

- **Usar la ruta pública, con una dirección imposible de adivinar:** descartada. Un enlace compartido o guardado en un historial seguiría abriendo el recibo sin sesión.
- **Subir la foto antes que el pago:** descartada. Una foto que no sube impediría anotar un pago que ya se hizo.
- **Guardar una copia por cada pago repartido:** descartada. Ocupa más y quitar una foto equivocada obligaría a buscar las copias.

## Consecuencias

- La limpieza de imágenes huérfanas tiene que reconocer los soportes antes de que exista el primero, o los borraría.
- La app y la web piden estas fotos con la sesión: no se puede usar el optimizador de imágenes ni un enlace directo. La web las pide por el reenvío, con la cookie; la app manda la cookie de la sesión en la cabecera `Cookie` de `expo-image` y las guarda solo en memoria.
- Los préstamos ([0073](./0073-un-prestamo-separa-capital-e-intereses.md)) usan los mismos soportes: el pagaré o contrato en el préstamo y el recibo en cada pago (`LOAN` y `LOAN_PAYMENT`), con la misma subida. Un archivo es visible mientras algún préstamo o pago vivo lo enlace.
