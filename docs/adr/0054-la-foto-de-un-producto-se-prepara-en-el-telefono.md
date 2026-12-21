# La foto de un producto se prepara en el teléfono

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #351; escrita aquí en la limpieza de comentarios (#435, spec #424).
> **Aplica a:** `pick-photo.ts`, `photo-editor.tsx`, `photo-field.tsx`, `shrink-photo.ts`, `use-edit-product.ts` y `use-create-product.ts` en `pos-system-app/src/features/products/`.

El servidor vuelve a procesar toda imagen ([0005](./0005-imagenes-en-object-storage-servidas-por-la-api.md)), así que mandar más solo gasta datos y tarda más con mala señal.

- El selector comprime la foto. Si además pasa de 1600 px, el lado mayor que guarda el servidor, la app la reduce antes de subirla; por encima de 24 megapíxeles la API la rechazaría. La copia va en WebP, que conserva la transparencia.
- Para la galería no se pide permiso: el selector del sistema solo entrega lo que la persona elige. La cámara sí lo pide.
- Al crear un producto, la foto se escoge en el formulario y se sube al guardar.
- Primero se sube la imagen y después se apunta el producto a ella, así el producto nunca queda con media imagen. Si la subida sirvió y lo segundo quedó sin respuesta, reintentar solo repite lo segundo.
- La clave subida se recuerda por la dirección de la foto en el teléfono. Se olvida al guardar, porque el teléfono puede entregar otra foto en la misma dirección, y cuando la API rechaza el cambio, para volver a subirla. Mientras no haya respuesta se conserva.
