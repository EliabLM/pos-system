# Cada entrada de la API tiene su propio límite de peticiones

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #244, #333, #405, #745 y #680; escrita aquí en la limpieza de comentarios (#429, spec #424).
> **Aplica a:** `pos-system-server/src/app.ts`, `pos-system-server/src/shared/infra/http/generalLimit.ts`, `pos-system-server/src/assistant/mcp.ts` y `pos-system-server/src/organizations/organizations.route.ts`.

El límite general de la API es de 1000 peticiones por minuto por persona con sesión y de 300 por IP sin sesión (el siguiente apartado). No sirve para todo: el asistente de muchas organizaciones llega desde las mismas IP, y un alta de organización ocupa mucho más que una lectura. Por eso **el orden de los middlewares en `createApp` importa**:

1. `/api/auth` va antes del límite general, porque Better Auth trae los suyos.
2. `/mcp` también va antes, con los suyos.
3. El límite general (`generalLimit.ts`). `/api/v1/health` y `/api/v1/ready` se lo saltan (`unlimited`): tienen que responder aunque esté lleno.
4. Todo lo demás, también los metadatos de OAuth, las páginas para conectar un asistente y la documentación.

## El límite general: por persona, o por IP sin sesión

Desde que la web entra por la API ([0068](./0068-la-web-entra-por-la-api-con-reenvio-y-una-sola-sesion.md)) todos los cajeros de un local llegan con la misma IP y cada pantalla hace varias peticiones; contados por IP se gastaban el tope entre todos (#745).

- Si la petición trae una sesión que Better Auth da por válida, se cuenta contra `user:<id de la persona>`, con tope de 1000 por minuto (`PERSON_LIMIT`). Se cuenta la persona y no la sesión para que iniciar sesión otra vez, o abrir otro dispositivo, no dé más tope.
- Si no hay sesión, o no es válida (cookie inventada, vencida, sin firma o de una sesión borrada), se cuenta contra `ip:<IP>`, con tope de 300 por minuto (`ANONYMOUS_LIMIT`). La clave de persona solo sale de una sesión que la base confirma, así que quien no la tiene no puede hacerse pasar por otra ni abrir contadores propios: la memoria del contador queda acotada por las personas reales más las IP.
- Si la base falla al leer la sesión, también se cuenta por IP.
- Una petición con sesión no gasta el tope de su IP, ni la frena que otros lo hayan gastado. Cambiar `x-forwarded-for` o `x-real-ip` no cambia la clave de una sesión.
- Las rutas sin sesión conservan su límite por IP: el inicio de sesión y el registro siguen en `/api/auth` con los de Better Auth, y la vista pública de una invitación cuenta por IP porque no lleva sesión.
- **Por qué 1000.** Con la web entera por la API, una pantalla hace de 6 a 12 peticiones del navegador (el panel 12, vender 11, ventas 9, turnos 7, productos 10, clientes 6, medidas en #680) más una de su servidor Next que valida el acceso (`/me/access`). Con 300 por minuto bastaban unas 30 pantallas por minuto para recibir 429; con 1000 caben unas 100, el doble de lo que hace una persona usando todo el rato. El tope de quien no trae sesión no cambia: inicio de sesión, registro y la vista pública de una invitación siguen con los suyos.
- La web no trata un 429 como sesión perdida: su servidor y su navegador muestran el aviso de espera y reintentan, y solo un 401 manda a iniciar sesión.
- Costo: una petición con cookie firmada lee la sesión en el límite y otra vez en la ruta. Una cookie sin firma válida no toca la base.

## El asistente

- Con un token válido se cuentan 300 por minuto y conexión, y 300 por minuto y organización. Esas peticiones **no gastan el límite de su IP**, ni las detiene que otro lo haya gastado.
- Contra la IP cuenta lo que no pasa esa comprobación: sin token, con uno vencido, de una conexión borrada o con otro `Host`.
- El de la conexión se revisa antes de buscar al actor en la base, con los datos firmados del token. El de la organización, después de comprobar que la conexión existe: una conexión borrada no le gasta el cupo a la organización.

## Crear la organización

`POST /api/v1/organizations` admite 10 intentos por hora, por persona y por IP. Las altas van de una en una y cada una que espera ocupa una conexión de la base. Además, su 409 dice qué NIT ya tiene negocio, y el límite frena a quien quiera averiguarlos (#405).

- Primero se cuenta la persona. Si ya pasó su límite no se cuenta la IP, para no gastar el de otros que salen por la misma.
- Se cuenta después de comprobar la sesión y el cuerpo: una petición con un campo inválido no gasta intento.

## Reenviar la confirmación del correo

`POST /api/v1/me/email-confirmation` admite 3 por hora por persona (#811): cada uno es un correo de la cuenta de Resend, que comparte un tope diario con Alfolí. Se cuenta después de comprobar que es el propietario, que hay llave y que el correo no está confirmado. El 429 lleva `Retry-After`, para que la pantalla diga a qué hora volver a pedir. El `/send-verification-email` de Better Auth está apagado: no hay otra forma de pedir el correo.

Subir imágenes tiene también su límite por organización ([0005](./0005-imagenes-en-object-storage-servidas-por-la-api.md)). De dónde sale la IP está en el [0006](./0006-ip-del-cliente-la-resuelve-la-api.md).

## El tamaño del cuerpo

Es de 100 KB en casi toda la API. Better Auth no pone un tope, así que la API lee el cuerpo de `/api/auth` como texto con ese límite y se lo entrega sin tocar. Un cuerpo vacío se quita, que es como lo vería Better Auth si lo leyera él. El 413 de esa ruta lleva el formato de Better Auth ([0007](./0007-un-solo-formato-de-error-en-la-api.md)). Las excepciones son subir una imagen, con `MAX_IMAGE_UPLOAD_MB`, y elegir la organización al conectar un asistente, con 1 KB.
