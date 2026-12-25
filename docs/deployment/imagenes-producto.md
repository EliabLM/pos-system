# Imágenes de producto (Object Storage)

Desde #347 ([ADR 0005](../adr/0005-imagenes-en-object-storage-servidas-por-la-api.md)) las imágenes de producto viven en un **bucket privado de OCI Object Storage**, al que solo la API llega por su API compatible con S3. La API las sube y las sirve; la web no tiene almacenamiento ni claves (#680): sube con `POST /api/v1/images` y ve las fotos por el reenvío. Antes vivían en un volumen de Coolify de la web (decisión 9 de #23); ese volumen ya no se monta en la web y lo borra Eliab cuando lo apruebe.

**Solo el propietario sube imágenes**, en la web y en la API. El administrador no puede (403).

## Cómo funciona

| Pieza | Dónde |
|-------|-------|
| Claves y su ruta guardada (`isValidKey`, `productImageKey`, `productImagePath`) | `packages/core/src/domain/image-keys.ts` |
| Puerto `ImageStorage` (`put`, `get`, `exists`, `delete`, `wasDeleted`), memoria, disco y bucket con respaldo | `packages/core/src/adapters/images/storage.ts` |
| Adaptador S3 para OCI (`S3ImageStorage`) y su configuración (`imageStorageFromEnv`) | `packages/core/src/adapters/images/s3-storage.ts`, `config.ts` |
| Validación (magic bytes) y compresión con `sharp` | `packages/core/src/adapters/images/product-image.ts` |
| Leer la subida y guardarla (`readUploadedImage`, `uploadProductImage`) | `packages/core/src/adapters/images/upload.ts` |
| Copia del volumen al bucket | `packages/core/src/adapters/images/copy.ts` y `src/scripts/copy-images-to-bucket.ts` (va en la imagen de la API) |
| Soportes de pago (fotos privadas de un pago, #824) | `packages/core/src/adapters/prisma/payment-receipts.ts`, `pos-system-server/src/purchases/payment-receipts.route.ts`; ver [Cuentas por pagar](../features/cuentas-por-pagar/README.md) |
| Barrido de imágenes sin producto | `packages/core/src/adapters/images/sweep.ts` y `src/scripts/sweep-orphan-images.ts` (va en la imagen de la API) |
| API: subir y servir | `POST /api/v1/images`, `GET /api/v1/images/<clave>` (`pos-system-server/src/images/`) |
| Web: subir, ver y descartar | Ninguna ruta propia (#670): sube con `POST /api/v1/images` y descarta con `DELETE /api/v1/images/<clave>` por `src/lib/images/upload-client.ts`; el reenvío convierte `/api/images/<clave>` en `/api/v1/images/<clave>`. Desde #680 la web no tiene `src/lib/storage/` ni acceso al bucket |

- **Subida:** multipart con un campo `file`. Exige `Content-Length` (411 si falta) y corta la lectura del cuerpo al superar el límite. Solo un propietario activo. Descartar una foto recién subida es `DELETE /api/v1/images/<clave>` (solo propietario, 204; no borra una imagen que ya usa un producto, 404 con la de otra organización). Tipos permitidos por contenido real: JPEG, PNG y WebP (SVG, GIF, HEIC… se rechazan con 415). Límite de entrada `MAX_IMAGE_UPLOAD_MB` (5 MB por defecto, 413 si se supera). Límite de 24 MP (422), para que una bomba de descompresión o varias subidas a la vez no agoten la memoria del VPS. La API admite 60 subidas por hora y organización (429 con `Retry-After`), contadas en memoria: un reinicio pone la cuenta en cero. La API responde los errores en RFC 9457 y `201 { key, url }`; la web arma con la `key` la ruta `/api/images/<clave>` que guarda el producto. Sin las variables `S3_*`, la API guarda en la carpeta `UPLOADS_DIR` si está definida (desarrollo, `pnpm verificar` y la E2E); sin ninguna responde 503. La subida no lleva `Idempotency-Key` (ADR 0005).
- **Procesado:** la imagen se decodifica una sola vez; se aplica la orientación EXIF, se quitan metadatos, se redimensiona a un máximo de 1600 px y se guarda en **WebP** por debajo de 400 KB (baja la calidad 80→50 y luego el tamaño si hace falta).
- **Claves:** las genera el servidor: `<organizationId>/products/<uuid>.webp`. Los soportes de pago (#824, [ADR 0072](../adr/0072-los-soportes-de-pago-son-privados.md)) usan `<organizationId>/payment-receipts/<uuid>.webp` en el mismo bucket: `GET /api/v1/images/<clave>` los rechaza (404) y solo los sirve `GET /api/v1/payment-receipts/<id>` a un propietario con sesión, con `Cache-Control: private, no-store`. Son las dos únicas formas válidas (sin `..`, `/` inicial, `\`, otras carpetas ni otras extensiones). Una lectura pública no puede llegar a nada más del bucket.
- **Lo que guarda un producto** en `image` sigue siendo `/api/images/<clave>`, la ruta de la web: los enlaces viejos siguen funcionando. La API convierte esa ruta en su propia URL (`https://api.posagil.com/api/v1/images/<clave>`).
- **Aislamiento:** un producto solo puede referenciar imágenes de su organización que estén en el almacenamiento (422 si la clave no existe), y el borrado solo actúa sobre claves de esa organización.
- **Borrado:** al cambiar o quitar la imagen de un producto (después de guardar en BD) y al borrar el producto definitivamente, solo en el bucket. El borrado suave conserva la imagen. El volumen nunca se borra desde la app: al borrar queda en el bucket la marca `<clave>.deleted` (objeto vacío), y con ella la web no la sirve desde el volumen ni el script de copia la vuelve a subir. Las imágenes borradas antes de #384 no tienen marca.
- **Lectura:** públicas por URL (UUID no adivinable), con `Cache-Control: public, max-age=31536000, immutable`, `ETag` (304 con `If-None-Match`), `nosniff` y CSP `default-src 'none'`; la API añade `Cross-Origin-Resource-Policy: cross-origin`. Una clave nunca se sobrescribe; cambiar la imagen crea una clave nueva. En la API la ruta está dentro del límite general de peticiones por IP.
  - En la web no piden sesión: el `matcher` de `src/middleware.ts` excluye las rutas que terminan en `.webp`, así el optimizador de `next/image` (`/_next/image`), que pide la imagen sin la cookie del usuario, la recibe. Si cambia el formato de las claves o ese `matcher`, hay que mantener pública esta ruta.

## Variables de entorno (web y API)

Las mismas en los dos recursos de Coolify. Los valores van **solo en Coolify** (#346), nunca en el repo.

| Variable | Ejemplo (no secreto) | Notas |
|----------|----------------------|-------|
| `S3_ENDPOINT` | `https://<namespace>.compat.objectstorage.<región>.oraclecloud.com` | Endpoint S3 de OCI. El cliente usa path-style. |
| `S3_REGION` | `sa-bogota-1` | Región del bucket. |
| `S3_BUCKET` | — | Nombre del bucket privado. |
| `S3_ACCESS_KEY_ID` | — | Customer Secret Key: el id. |
| `S3_SECRET_ACCESS_KEY` | — | Customer Secret Key: el secreto. |
| `MAX_IMAGE_UPLOAD_MB` | `5` | Opcional, solo en la API. |
| `UPLOADS_DIR` | — | Solo desarrollo y pruebas, en la API (`pnpm verificar` y los E2E). La web ya no la lee desde #680; en producción se quita de su recurso. |

**Las cinco `S3_*` o ninguna.** Con algunas pero no todas, la API no arranca y el log nombra las que faltan.

**Sin las variables:** nada se rompe. La API arranca, avisa en el log `Imágenes: faltan las variables S3_*`, responde 503 a `POST` y `GET /api/v1/images` y sigue dando las URL de imagen de la web (`WEB_URL`), como antes.

`STORAGE_DRIVER` ya no existe: bórrala de Coolify si está.

## Despliegue (orden)

1. Ops (#346): el bucket privado, las claves y las cinco variables cargadas en la API (la web ya no las lleva, #680).
2. Desplegar migrador, API y web con el mismo SHA, como siempre ([`estrategia-despliegue.md`](./estrategia-despliegue.md)). Las fotos viejas solo se ven si la copia del paso siguiente ya se hizo: tras #680 la web no lee del volumen y la API solo sirve el bucket.
3. Copiar el volumen al bucket. El script va en la **imagen de la API** (la de la web empaqueta el núcleo y no lo trae). En el VPS, un contenedor de un solo uso de esa imagen, con el mismo SHA desplegado, monta el volumen de la web **en solo lectura** y toma las variables `S3_*` del contenedor de la API, sin escribirlas en la línea de comandos ni en disco:

   ```bash
   WEB=<contenedor de la web>    # docker ps --format '{{.Names}}' | grep …
   API=<contenedor de la API>
   docker run --rm --user node \
     --volumes-from "$WEB:ro" \
     --env-file <(docker exec "$API" printenv | grep '^S3_') \
     ghcr.io/eliablm/pos-system-server:<sha> \
     node /app/packages/core/dist/scripts/copy-images-to-bucket.js /app/uploads
   ```

   Solo descarga la imagen; no compila. Necesita salida a internet para llegar a OCI (la red por defecto de Docker basta). Copia cada imagen de `/app/uploads` con su misma clave. Es idempotente: lo que ya está en el bucket no se vuelve a escribir, así que se puede correr otra vez si algo falla. Nunca cambia ni borra el volumen. Termina con un resumen: `Copiadas: N. Ya existentes: N. Borradas (no se vuelven a subir): N. Fallidas: N. Ignoradas (no son imágenes): N.` y sale con código 1 si alguna falló (se listan con su error).
4. Qa verifica: las fotos viejas y nuevas en la web y en la app; `GET https://api.posagil.com/api/v1/images/<clave>` responde `image/webp`.
5. **Pendiente de Eliab, irreversible:** cuando Qa lo confirme, borrar el volumen `pos-uploads` de la web. Desde #680 la web ya no lo monta ni lee `UPLOADS_DIR`; el volumen sigue en el servidor, sin uso, hasta que Eliab lo apruebe.

Para revisar el adaptador real contra el bucket (fuera de la CI, con las variables exportadas): `pnpm --filter @pos/server test:oci` sube, lee, comprueba y borra un objeto.

## Barrido de imágenes sin producto (Ops)

Cada subida guarda un objeto aunque el producto nunca se guarde. El script borra del bucket las imágenes que **ningún producto usa** y que se subieron **hace más de 24 horas**. Un soporte de pago cuenta como usado mientras tenga su fila en `payment_receipts`, que existe mientras algún pago lo enlace, aunque el pago esté borrado (#824): el barrido nunca borra un soporte enlazado. El proyecto no tiene tareas programadas: lo corre Ops a mano, por ejemplo una vez por semana.

Se corre dentro del contenedor de la API, que ya tiene `DATABASE_URL` y las `S3_*`:

```bash
API=<contenedor de la API>
# 1. Solo lista lo que borraría. No cambia nada.
docker exec "$API" node /app/packages/core/dist/scripts/sweep-orphan-images.js
# 2. Revisada la lista, borra.
docker exec "$API" node /app/packages/core/dist/scripts/sweep-orphan-images.js --delete
```

Resumen: `Sin producto: N. Borradas: N. En uso: N. Recientes: N. De organizaciones desconocidas: N. Fallidas: N.` Sale con código 1 si alguna falló; se puede repetir.

**Lo que borra no se recupera.** Por eso:

- Sin `--delete` no borra nada.
- Cuenta como uso cualquier producto, también los desactivados y los borrados.
- No toca las imágenes de una organización que la base no tenga. Si apunta a otra base, o a una conexión que no ve las filas, no borra nada.
- Una base **restaurada a una copia vieja** sí tiene las organizaciones pero no los productos recientes: no correrlo contra una base así.

Necesita que las claves del bucket permitan **listar** objetos, además de leer, escribir y borrar. Si la política de OCI no lo permite, la simulación falla sin tocar nada.

## Pruebas

```bash
pnpm -C pos-system-client test                  # incluye el cliente de subida de la web (upload-client)
pnpm --filter @pos/server test                 # adaptador S3 contra un servidor local, configuración y copia
pnpm --filter @pos/server test:db              # POST y GET /api/v1/images por HTTP y el barrido (images.db.test.ts, sweep-images.db.test.ts)
```

Las pruebas de la CI usan el almacenamiento en memoria del núcleo detrás del mismo puerto.
