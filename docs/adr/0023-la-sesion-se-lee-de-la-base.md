# La sesión se lee de la base en cada petición

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #19, #69, #176 y #242; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `packages/core/src/adapters/auth/` (`actor.ts`, `auth.ts`, `options.ts`, `env.ts`) y toda entrada que crea su instancia con `createAuth()`.

El actor busca la sesión en la tabla `sessions` cada vez, sin la caché en cookie de Better Auth. Así, cerrar la sesión o borrar su fila deja fuera a esa persona en la siguiente petición. Cambiar una contraseña desde Usuarios y dar de baja a alguien se apoyan en eso: borran sus sesiones.

## Quién puede entrar

- La regla (`canSignIn`) corre al crear la sesión, cuando la contraseña ya se comprobó. Por eso puede decir que la cuenta, la membresía, la organización o la tienda están desactivadas: solo lo lee quien sabe la contraseña. Una persona dada de baja recibe el mismo mensaje que una contraseña errada.
- Ese rechazo lleva el código `SIGN_IN_DENIED`. Con él la app sabe que el mensaje es para la persona y no un error propio de Better Auth. La app no puede importar el núcleo y repite el código: se cambian juntos.
- Quien no tiene membresía sí entra: le falta crear su negocio o aceptar una invitación.

## Consecuencias

- Las contraseñas siguen en bcrypt porque las cuentas anteriores a Better Auth ya lo usaban. Better Auth las lee de la cuenta `credential` (`accounts.password`), no de `users`.
- En producción la entrada no arranca sin `BETTER_AUTH_URL`, que es el origen de confianza, ni sin `BETTER_AUTH_SECRET`. La comprobación se salta en `next build`, que también corre con `NODE_ENV=production` y puede no tener esas variables.
- `env.ts` no importa nada: la web lo llama desde `src/instrumentation.ts`, que Next también carga en el runtime edge.
- Las acciones de la web que escriben la cookie dependen del plugin `nextCookies`, que va siempre de último.
