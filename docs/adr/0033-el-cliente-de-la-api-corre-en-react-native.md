# El cliente de la API corre también en React Native

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #243, #248, #305 y #351; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `packages/api-client/src/index.ts`.

`@pos/api-client` lo usa la app, donde faltan cosas que un navegador o Node tienen. Cuatro partes del código parecen rodeos y son por eso:

- **La cookie se pone a mano** con `getCookie`, porque la app no tiene un almacén de cookies. En ese caso la petición va con `credentials: 'omit'`, para que sea la única que se envía.
- **`newIdempotencyKey` tiene tres fuentes.** React Native puede no traer `crypto`. Sin una fuente segura usa `Math.random`: la clave no es un secreto, solo tiene que ser única para una persona en 24 horas ([0003](./0003-idempotencia-de-las-escrituras.md)).
- **`uploadImage` acepta `{ uri, name, type }`.** Es lo que lee el `FormData` de React Native. Los tipos de la web solo conocen `Blob`, y de ahí la conversión de tipo. La app le pasa un `File` de `expo-file-system` porque el `fetch` de Expo no envía el objeto `{ uri, name, type }`.
- **El cuerpo de esa subida se convierte a `{ file: string }`**, que es como el contrato describe el campo multipart. Lo que viaja es el formulario.

## Consecuencias

- Con `unwrap()`, toda respuesta de error se lanza como `ApiClientError` con la forma de un problema ([0007](./0007-un-solo-formato-de-error-en-la-api.md)). `/api/auth` y un proxy no responden así, y el cliente los convierte. Sin respuesta, por ejemplo sin red, sale el error de `fetch` tal cual.
