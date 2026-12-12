# La sesión se lee de la base en cada petición

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #19, #69, #176 y #242; escrita aquí en la limpieza de comentarios (#428, spec #424). El cambio de contraseña corta los asistentes desde #449.
> **Aplica a:** `packages/core/src/adapters/auth/` (`actor.ts`, `auth.ts`, `options.ts`, `env.ts`), `updateMember` de `packages/core/src/adapters/prisma/users.ts`, `user-form-sheet.tsx` de la web y toda entrada que crea su instancia con `createAuth()`.

El actor busca la sesión en la tabla `sessions` cada vez, sin la caché en cookie de Better Auth. Así, cerrar la sesión o borrar su fila deja fuera a esa persona en la siguiente petición. Cambiar una contraseña desde Usuarios y dar de baja a alguien se apoyan en eso: borran sus sesiones.

**El asistente va aparte.** `/mcp` no mira `sessions`: identifica a la persona por su token y obtiene el actor con `getConnectionActor`, que comprueba en cada llamada que la persona y su membresía sigan activas. Borrar sesiones no lo desconecta. Por eso la baja ([0026](./0026-la-baja-conserva-el-historial.md)) y el cambio de contraseña borran además sus conexiones en la organización ([0029](./0029-las-conexiones-de-asistente-se-borran.md)).

## Cambiar una contraseña

- Una contraseña se cambia desde Usuarios, en la web o en la API, y las dos pasan por `updateMember`.
- En una sola transacción guarda la contraseña, borra las sesiones, borra las conexiones de asistente y lo registra en la auditoría con cuántas sesiones y cuántos asistentes fueron.
- `createAuth` cierra `/change-password` de Better Auth: cambiaría la contraseña sin cortar los asistentes ni dejar auditoría. Ninguna pantalla lo usaba. Quien lo abra hace antes esas dos cosas en la misma transacción.
- No hay restablecimiento por correo. Quien lo configure hace lo mismo.

En Usuarios de la web, la hoja de editar sigue montada cuando está cerrada. Por eso borra la contraseña escrita al cerrarse: si sobreviviera, se guardaría en la siguiente persona que se edite. Los campos se declaran `new-password` para que un gestor de contraseñas no los llene con la del propietario.

## Quién puede entrar

- La regla (`canSignIn`) corre al crear la sesión, cuando la contraseña ya se comprobó. Por eso puede decir que la cuenta, la membresía, la organización o la tienda están desactivadas: solo lo lee quien sabe la contraseña. Una persona dada de baja recibe el mismo mensaje que una contraseña errada.
- Ese rechazo lleva el código `SIGN_IN_DENIED`. Con él la app sabe que el mensaje es para la persona y no un error propio de Better Auth. La app no puede importar el núcleo y repite el código: se cambian juntos.
- Quien no tiene membresía sí entra: le falta crear su negocio o aceptar una invitación.

## Consecuencias

- Las contraseñas siguen en bcrypt porque las cuentas anteriores a Better Auth ya lo usaban. Better Auth las lee de la cuenta `credential` (`accounts.password`), no de `users`.
- Al cambiar una contraseña, el hash se calcula antes de abrir la transacción: bcrypt es lento a propósito y dentro retendría una conexión.
- En producción la entrada no arranca sin `BETTER_AUTH_URL`, que es el origen de confianza, ni sin `BETTER_AUTH_SECRET`. La comprobación se salta en `next build`, que también corre con `NODE_ENV=production` y puede no tener esas variables.
- `env.ts` no importa nada: la web lo llama desde `src/instrumentation.ts`, que Next también carga en el runtime edge.
- Las acciones de la web que escriben la cookie dependen del plugin `nextCookies`, que va siempre de último.
