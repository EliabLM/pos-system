# Imágenes en Object Storage servidas por la API

> **Fecha:** 2026-12-10 · **Estado:** Aceptada. Implementada en #347 (spec #340).
> **Aplica a:** `@pos/core/images`, `pos-system-server/src/images/` y `pos-system-client/src/lib/storage/`.

## Contexto

Las imágenes de los productos vivían en el disco del contenedor de la web, en un volumen de Coolify sin respaldo: si el volumen se pierde, se pierden todas las fotos. La API armaba la URL de cada imagen con el origen de la web (`WEB_URL`), así que dependía de ella, y no podía recibir subidas: la app (spec 6a) necesita tomar la foto de un producto y subirla.

## Decisión

- Las imágenes viven en un **bucket privado de OCI Object Storage** (capa gratuita), al que la web y la API llegan por su API compatible con S3 con claves de cliente (Customer Secret Keys). No se usa ninguna API de pago ni URL del proveedor: el bucket nunca se abre al público.
- El almacenamiento es un **puerto del núcleo** (`ImageStorage` en `@pos/core/images`: `put`, `get`, `exists`, `delete`, `wasDeleted`; el bucket y el de memoria además listan, `ListableImageStorage`) con un adaptador S3 (`S3ImageStorage`, path-style, sin los checksums CRC que los SDK recientes mandan por defecto y OCI no acepta), uno en memoria para las pruebas y uno de disco para el volumen de antes. El procesamiento (`sharp` a WebP, 1600 px, menos de 400 KB, límite de entrada `MAX_IMAGE_UPLOAD_MB`) y la subida (`readUploadedImage`, `uploadProductImage`) también están en el núcleo: la web y la API aplican las mismas reglas.
- Las claves no cambian: `<organización>/products/<uuid>.webp`, generadas por el servidor. Solo se lee una clave con esa estructura, así que una lectura pública no puede llegar a nada más del bucket. La comprobación (`isValidKey`) no exige que el nombre sea un UUID: acepta cualquier id de letras, números y guiones.
- La API sube con `POST /api/v1/images` (multipart, campo `file`, **solo el propietario**, bajo su organización) y sirve con `GET /api/v1/images/<clave>`: pública (la clave lleva un UUID imposible de adivinar), `Cache-Control: public, max-age=31536000, immutable`, `ETag` con 304, `nosniff` y `Cross-Origin-Resource-Policy: cross-origin`. La subida responde `{ key, url }`. Las URL de imagen de los productos que da la API pasan a ser las suyas.
- Lo que guarda un producto en `image` no cambia: `/api/images/<clave>`, la ruta de la web. La web sigue sirviéndola (lee del bucket a través del núcleo), así que los enlaces viejos no se rompen; la API convierte esa ruta en su propia URL.
- Variables, las mismas en la web y la API: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` y `S3_SECRET_ACCESS_KEY`. **Las cinco o ninguna**: algunas sin las demás es un despliegue roto y la entrada no arranca, nombrando las que faltan.
- **Sin las variables nada se rompe**: la web sigue con el volumen, como antes, y avisa en el log; la API responde 503 a subir y servir, avisa en el log y sigue dando las URL de la web.
- **Paso del volumen al bucket sin corte:** con el bucket configurado y el volumen aún montado (`UPLOADS_DIR`), la web lee primero del bucket y, si la imagen no está, del volumen. Escribe y borra solo en el bucket: el volumen ya no cambia. Un script idempotente (`copy-images-to-bucket.js`, en la imagen de la API, que Ops corre en un contenedor de un solo uso con el volumen de la web en solo lectura) copia el volumen al bucket con las mismas claves y deja un resumen.
- **Borrar deja una marca** (#384): el objeto vacío `<clave>.deleted`, que no es una clave de imagen y por eso nunca se sirve. Con ella el volumen de respaldo no vuelve a mostrar una imagen borrada y el script de copia no la sube otra vez. Se prefirió a una tabla (pedía migración) y a que la copia consultara la base (no resolvía la lectura desde el volumen).
- **Tope y barrido de huérfanas** (#384): 60 subidas por hora y organización en la web y en la API (429; cada proceso cuenta las suyas en memoria), y un script que borra del bucket las imágenes sin producto de más de 24 horas. No hay tareas programadas en el proyecto: lo corre Ops.
- La subida **no lleva `Idempotency-Key`** (excepción a ADR 0003): un reintento solo crea otra clave que ningún producto usa, no duplica nada que el negocio vea, y guardar respuestas de un cuerpo multipart de megas no compensa. Lo mismo vale para el CRUD de catálogo del spec 6a.

## Opciones consideradas

- **Seguir en el volumen y que la API lo lea por la red de la web**: descartada. Mantiene el riesgo de perder las fotos y la dependencia de la API con la web.
- **Bucket público o URL prefirmadas (PAR) del proveedor**: descartada. La URL quedaría atada a OCI, saldría del dominio del producto y un bucket público expone todo lo que haya en él. Servir por la API cuesta un salto, que la caché inmutable vuelve casi gratis.
- **Que la API falle al arrancar sin las variables** (como con `WEB_URL`): descartada para el paso a producción. Un despliegue sin las variables tumbaría la API; así sigue funcionando y lo dice en el log.
- **Copiar antes de desplegar y cambiar de golpe**: descartada. Obliga a un orden exacto; con la lectura de respaldo da igual si la copia corre antes o después.
- **Guardar en `image` la URL de la API**: descartada. Cambiaría todas las filas y rompería la web mientras sigue con sus actions; la ruta de siempre es neutral y cada entrada arma la suya.

## Consecuencias

- La API depende del bucket para las imágenes y `sharp` entra a su imagen Docker. Su instalación usa `--no-optional`, que deja fuera el binario de `sharp` por plataforma: el Dockerfile lo instala aparte, en la versión que pide `sharp`, y la CI comprueba en la imagen arm64 que procesa una imagen.
- El volumen de la web queda solo para leer lo que no se copió. Borrarlo es irreversible y queda para Eliab cuando Qa verifique las imágenes; después se quita `UPLOADS_DIR` y la web lee solo del bucket.
- Las pruebas de la CI usan el almacenamiento en memoria detrás del mismo puerto. La prueba del adaptador real contra OCI (`pnpm --filter @pos/server test:oci`) corre aparte, con las variables.
- Las escrituras de productos (#350) asocian una imagen por su clave, solo de la organización, y la app la sube con `uploadImage()` de `@pos/api-client` (#351).

## Cuidados del procesamiento y el borrado

Ampliado en la limpieza de comentarios (#428, spec #424).

- **La memoria del VPS es poca y compartida.** `sharp` usa un hilo por imagen y no guarda caché. El tamaño se lee de la cabecera antes de decodificar, y más de 24 megapíxeles (unos 96 MB en memoria) se rechazan: así no la agota una imagen hecha para eso. El límite es por imagen: no hay uno para cuántas se procesan a la vez. La imagen se decodifica una sola vez, y cada intento de calidad parte de esos píxeles.
- **La subida exige `Content-Length`** y aun así corta la lectura en el límite, por si el tamaño declarado es falso. El formato se reconoce por los primeros bytes, no por el nombre ni el tipo que envía el cliente.
- **Borrar escribe primero la marca y después quita el objeto.** Si falla a mitad, borrar otra vez lo termina.
- **Un producto solo apunta a una imagen de su organización que exista.** Sin almacenamiento configurado no se puede comprobar que exista. La imagen anterior se borra después de guardar la nueva referencia, y solo si ningún producto de la organización la usa. Si ese borrado falla, el producto queda guardado.
- **El barrido conserva la imagen ante la duda**, porque lo que borra no se recupera. Cuenta cualquier producto de cualquier organización, también inactivo o borrado. No toca una imagen cuya organización no encuentra en la base, sea porque la `DATABASE_URL` es de otra o porque el rol no ve las filas. Vuelve a preguntar justo antes de borrar, y sin `--delete` solo muestra la lista.
- **Los dos scripts importan solo lo que usan**, sin el procesamiento (`sharp`).
- En disco se escribe a un archivo temporal y se renombra, para que nadie lea una imagen a medias.
- **La web resuelve el almacenamiento al primer uso** (`getStorage`), y las escrituras de productos solo cuando hay una imagen que buscar o borrar.
- **`/api/images/<clave>` de la web es pública por su URL.** El middleware no la toca, porque su `matcher` deja fuera las extensiones de imagen, y así el optimizador de `next/image` la pide sin la cookie de la persona.
