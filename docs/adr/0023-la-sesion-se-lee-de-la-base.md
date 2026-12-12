# La sesión se lee de la base en cada petición

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #19, #69, #176 y #242; escrita aquí en la limpieza de comentarios (#428, spec #424). El cambio de contraseña corta los asistentes desde #449.
> **Aplica a:** `packages/core/src/adapters/auth/` (`actor.ts`, `auth.ts`, `options.ts`, `env.ts`), `pos-system-app/src/features/session/` y `src/app/_layout.tsx` de la app, `updateMember` de `packages/core/src/adapters/prisma/users.ts`, `user-form-sheet.tsx` de la web y toda entrada que crea su instancia con `createAuth()`.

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

## En la web

Ampliado en la limpieza de comentarios (#434, spec #424).

- **El middleware solo mira que exista la cookie de sesión.** No consulta la base ni lee roles, y no añade cabeceras de identidad. Quien decide el acceso a los datos es el servidor: los layouts de `dashboard` y de `onboarding` redirigen según la membresía (según el rol redirige `dashboard-shell`, en el navegador), y las server actions y las rutas que leen o escriben datos de una organización resuelven el actor ([0016](./0016-el-actor-abre-el-aislamiento.md)). La excepción es la lectura de imágenes, que es pública ([0005](./0005-imagenes-en-object-storage-servidas-por-la-api.md)).
- **El formulario de entrada no dice si la cuenta existe:** correo desconocido y contraseña errada dan el mismo mensaje.
- Los mensajes de Better Auth están en inglés y los de nuestros hooks en español. Cuando `authErrorMessage` no reconoce el estado ni el código, muestra el mensaje del error solo si parece uno de los nuestros; si no, uno general.
- **Al cerrar sesión se borra lo que la web guardó**, para que la siguiente persona en la misma pestaña no vea datos de la anterior: la caché de TanStack Query y el store persistido en `sessionStorage` (`performLogoutCleanup`). La salida desde una invitación borra el store y recarga la página.

## En la app

Ampliado en la limpieza de comentarios (#435, spec #424).

- **Antes de `/me` se llama a `/api/auth/get-session`.** `/me` renueva la sesión en la base sin decirlo, y solo `/api/auth` entrega el nuevo vencimiento al teléfono.
- **Cerrar sesión borra la del teléfono aunque no haya red.** El plugin de Expo vacía el almacén antes de enviar la petición, y el fallo se ignora.
- **Una sesión guardada que no se pudo comprobar cuenta como iniciada.** Se abren las pestañas: Inicio muestra el error de sus lecturas, su «Reintentar» vuelve a preguntar quién es, y Perfil permite salir.
- **Las pestañas leen quién es sin preguntar** (`useKnownRole`). Si preguntaran después de un fallo, la app volvería a cargar, las desmontaría y las montaría para preguntar otra vez, sin fin.
- **`retryMe` es solo para algo que la persona hace** (tocar o deslizar), porque mientras pregunta la app vuelve a cargar.
