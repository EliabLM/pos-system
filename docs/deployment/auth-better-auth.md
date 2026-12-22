# Autenticación en el despliegue (Better Auth)

Desde #19 el client usa Better Auth. Esto es lo que hay que configurar y revisar al desplegarlo (Coolify, #24).

> **Desde #669 la única Better Auth es la de la API.** La web inicia sesión a través de su reenvío de `/api/*` y ya no usa las variables de abajo: ver [web-por-la-api.md](./web-por-la-api.md). Esta página queda por la sección de la API y la de la IP del cliente.

## Variables del client

| Variable | Obligatoria | Para qué |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | Sí en producción (32 caracteres o más) | Firma las cookies de sesión. Generar con `openssl rand -base64 48`. |
| `BETTER_AUTH_URL` | Sí en producción | Origen público de la app (`https://posagil.<dominio>`). Better Auth solo acepta peticiones de ese origen. |
| `HTTPS_ENABLED` | No | Déjala sin definir en producción: Better Auth marca la cookie `Secure` (y le pone el prefijo `__Secure-`) porque la URL es https. Solo `'false'` la quita, para local o CI por http. |

Sin `BETTER_AUTH_URL` o sin `BETTER_AUTH_SECRET`, el servidor no arranca en producción (`src/instrumentation.ts`). El build no las necesita.

## La API (`pos-system-server`, #242)

Monta el mismo Better Auth en `/api/auth`, sobre la misma base. Necesita `BETTER_AUTH_SECRET` (el **mismo** que el client) y `BETTER_AUTH_URL` (el origen público de la API); sin ellas no arranca en producción.

- Necesita además `WEB_URL`: el origen público de la web (`https://pos.posagil.com`), que sirve las imágenes de producto. La API devuelve la URL absoluta de cada imagen a partir de él (#291). Es obligatoria en producción: sin ella no arranca. En local vale `http://localhost:3000`.
- Su cookie se llama `pos-api.session_token` (`__Secure-pos-api.session_token` con https). Desde #669 es también la de la web, en su dominio.
- Confía además en el esquema de la app móvil, `possystemapp://`, y en `WEB_URL`.
- Borrar la sesión en la base (cambio de contraseña desde la web, por ejemplo) la cierra también en la API.
- El límite de intentos es el mismo de abajo, con un contador propio del proceso de la API.

## IP del cliente y límite de intentos

El login admite 5 intentos por minuto e IP. La IP sale de la primera cabecera válida de esta lista (`CLIENT_IP_HEADERS` en `packages/core/src/adapters/auth/options.ts`):

1. `x-real-ip`: en la web, Traefik la pone con la IP de quien se conecta (un solo valor). La API no confía en la que llega: la sobrescribe con la IP que resuelve Express (`trust proxy` = 1, el último salto de `x-forwarded-for`).
2. `x-forwarded-for`: solo si trae **una** IP. Si trae varias (`a, b`), Better Auth la descarta.

Si ninguna sirve, todos los clientes comparten un mismo contador y el log muestra "Rate limiting could not determine a client IP". Tras desplegar, comprobar que ese aviso no aparece.

Riesgos:

- Ni el contenedor del client ni el de la API deben quedar expuestos sin pasar por Traefik: sin proxy, el cliente puede inventar esas cabeceras y saltarse el límite.
- Con Cloudflare delante, Traefik vería la IP de Cloudflare: habría que leer `cf-connecting-ip` y configurar `trustedProxies` en la web, y en la API volver a contar los saltos de `trust proxy`.
- El contador vive en la memoria del proceso: con varias instancias, cada una cuenta por su lado.

## Invitaciones (#20)

No hay servicio de correo: el propietario copia el enlace `<BETTER_AUTH_URL>/invitacion/<id>` desde Usuarios y lo envía por el canal que quiera. El enlace vence en 7 días y se puede revocar. Quien lo abre debe entrar o registrarse con el correo invitado; no se verifica el correo, así que el enlace es el secreto (UUIDv4 aleatorio): compártelo solo con la persona invitada. La ruta `/invitacion/` es pública en el middleware.
