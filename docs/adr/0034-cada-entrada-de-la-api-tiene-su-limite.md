# Cada entrada de la API tiene su propio límite de peticiones

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #244, #333 y #405; escrita aquí en la limpieza de comentarios (#429, spec #424).
> **Aplica a:** `pos-system-server/src/app.ts`, `pos-system-server/src/assistant/mcp.ts` y `pos-system-server/src/organizations/organizations.route.ts`.

El límite general de la API es de 300 peticiones por minuto y por IP. No sirve para todo: el asistente de muchas organizaciones llega desde las mismas IP, y un alta de organización ocupa mucho más que una lectura. Por eso **el orden de los middlewares en `createApp` importa**:

1. `/api/auth` va antes del límite general, porque Better Auth trae los suyos.
2. `/mcp` también va antes, con los suyos.
3. El límite general. `/api/v1/health` y `/api/v1/ready` se lo saltan (`unlimited`): tienen que responder aunque esté lleno.
4. Todo lo demás, también los metadatos de OAuth, las páginas para conectar un asistente y la documentación.

## El asistente

- Con un token válido se cuentan 300 por minuto y conexión, y 300 por minuto y organización. Esas peticiones **no gastan el límite de su IP**, ni las detiene que otro lo haya gastado.
- Contra la IP cuenta lo que no pasa esa comprobación: sin token, con uno vencido, de una conexión borrada o con otro `Host`.
- El de la conexión se revisa antes de buscar al actor en la base, con los datos firmados del token. El de la organización, después de comprobar que la conexión existe: una conexión borrada no le gasta el cupo a la organización.

## Crear la organización

`POST /api/v1/organizations` admite 10 intentos por hora, por persona y por IP. Las altas van de una en una y cada una que espera ocupa una conexión de la base. Además, su 409 dice qué NIT ya tiene negocio, y el límite frena a quien quiera averiguarlos (#405).

- Primero se cuenta la persona. Si ya pasó su límite no se cuenta la IP, para no gastar el de otros que salen por la misma.
- Se cuenta después de comprobar la sesión y el cuerpo: una petición con un campo inválido no gasta intento.

Subir imágenes tiene también su límite por organización ([0005](./0005-imagenes-en-object-storage-servidas-por-la-api.md)). De dónde sale la IP está en el [0006](./0006-ip-del-cliente-la-resuelve-la-api.md).

## El tamaño del cuerpo

Es de 100 KB en casi toda la API. Better Auth no pone un tope, así que la API lee el cuerpo de `/api/auth` como texto con ese límite y se lo entrega sin tocar. Un cuerpo vacío se quita, que es como lo vería Better Auth si lo leyera él. El 413 de esa ruta lleva el formato de Better Auth ([0007](./0007-un-solo-formato-de-error-en-la-api.md)). Las excepciones son subir una imagen, con `MAX_IMAGE_UPLOAD_MB`, y elegir la organización al conectar un asistente, con 1 KB.
