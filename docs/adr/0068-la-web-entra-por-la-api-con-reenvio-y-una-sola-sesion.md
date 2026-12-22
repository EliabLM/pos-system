# La web entra por la API con un reenvío y una sola sesión

> **Fecha:** 2026-12-20 · **Estado:** Aceptada en el grill del spec 7 (#666). Implementada en #669 y cerrada en #680 ([web-por-la-api.md](../deployment/web-por-la-api.md)).
> **Aplica a:** el inicio de sesión de la web y de la API, el servidor Next de la web y `auth/` de la API y del núcleo. Complementa [0036](./0036-la-api-tiene-su-propia-cookie.md).

La web deja las server actions y pasa a la API ([0002](./0002-nucleo-unico-con-dos-entradas.md)). Hoy cada una tiene su Better Auth, sobre las mismas tablas, pero con cookies distintas, y la API no acepta la cookie de la web ni tiene CORS ([0036](./0036-la-api-tiene-su-propia-cookie.md)). La web tenía que poder llamar a la API sin abrir esa puerta.

## Decisión

- **El servidor Next de la web reenvía `/api/*` a la API** por la red interna de Docker/Coolify. El navegador solo habla con `pos.posagil.com`; la API sigue sin CORS y con su propia cookie, que ahora queda en el dominio de la web.
- **Una sola Better Auth, la de la API.** La web borra la suya. Al desplegar, todas las sesiones anteriores de la web dejan de valer y cada usuario inicia sesión una vez.
- **El canal se fija al iniciar sesión y queda en la sesión.** La API decide si la sesión es de la web o de la app según desde dónde se entra, y cada acción toma el canal de la sesión. No se acepta una cabecera por petición que lo diga.
- **Los layouts de la web no leen la base.** Dónde entra quien tiene sesión (al sistema, al alta del negocio o bloqueado, con su motivo) lo dice `GET /api/v1/me/access`, que el servidor Next llama con la cookie y la IP reenviadas (#680). Un 401 manda a iniciar sesión; un 429 muestra el aviso de espera y reintenta.
- **El reenvío pasa la IP real** en `X-Forwarded-For`, y la API solo confía en ese salto, para que los límites de intentos y la Bitácora no vean a todos los usuarios como el servidor de la web.

## Opciones consideradas

- **Cookie compartida en `.posagil.com` y el navegador llamando a `api.posagil.com`:** descartada. Obliga a abrir CORS con credenciales y a deshacer [0036](./0036-la-api-tiene-su-propia-cookie.md).
- **Reenvío, pero la API aprende a leer también la cookie de la web:** descartada. Deja dos Better Auth vivas y dos formas de cerrar sesión.
- **Canal por cabecera en cada petición:** descartada. La app también podría mandarla y la Bitácora diría «Web» sin serlo.

## Consecuencias

- El contenedor de la web deja de tener la URL de la base y las claves del almacenamiento: si alguien entra a él, no llega a los datos.
- Cada petición de la web da un salto más (Next → API), dentro de la misma red.
- La sesión gana un campo de canal (migración sin pérdida de datos).
- Un cambio de dominio de la web obliga a actualizar los orígenes de confianza de la API.
- Una sesión cerrada por la API (por ejemplo, el propietario desactiva a la persona con la sesión abierta) llega a la web como un 401 de `/me/access` y el login se ve sin motivo: el 401 no dice quién era, y decirlo sería revelar si la cuenta existe. El motivo se ve al volver a entrar con la clave correcta (#753).
