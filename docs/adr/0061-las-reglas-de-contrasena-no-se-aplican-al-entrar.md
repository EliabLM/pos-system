# Las reglas de contraseña se aplican al ponerla, nunca al entrar

> **Fecha:** 2026-12-15 · **Estado:** Aceptada. Implementada en #445.
> **Aplica a:** `validation.ts` y `common-passwords.ts` en `packages/core/src/domain/`, `options.ts` y `users.ts` en `packages/core/src/adapters/`, `POST /api/v1/users/{id}/password`, los formularios de registro, entrada y edición de usuarios de la web, y la edición de usuarios de la app.

Hay una sola regla, `validatePassword` de `@pos/core/validation`, y corre donde una contraseña se crea o se cambia:

- el registro (`/api/auth/sign-up/email`), que también usa quien llega por una invitación: aceptar la invitación no pide contraseña;
- el cambio desde Usuarios, en la web y en la API, que pasa por `updateMember` ([0023](./0023-la-sesion-se-lee-de-la-base.md)).

Los formularios de la web llaman a la misma función, para que digan lo mismo que el servidor. La app no la repite (#647): al cambiar una contraseña en Usuarios envía lo escrito y muestra bajo el campo el motivo que responde la API, así la lista de palabras comunes vive en un solo lugar. La envía antes que los demás datos, para que un rechazo no deje cambios a medias. La página de entrada del asistente solo inicia sesión.

**Al iniciar sesión no se comprueba ninguna regla**, ni en el servidor ni en el formulario, que solo pide que la contraseña esté escrita. Las reglas se endurecen con el tiempo y quien ya tiene cuenta no puede quedarse fuera: no hay restablecimiento por correo. Quien lo configure usa esta misma regla.

## Qué se rechaza

- Menos de 8 caracteres o más de 128, y la que no tenga mayúscula, minúscula, número y símbolo, o repita un carácter cuatro veces seguidas.
- **Una palabra muy común rodeada de números o símbolos.** Se compara la palabra base: en minúsculas, sin tildes y sin lo que no sea letra al principio y al final. Así `Password123!` es `password`. Comparar la contraseña entera no servía, porque ninguna de las comunes cumple las demás reglas.
- La lista va en el repo, sin dependencia ni servicio externo, y sus palabras se escriben ya en esa forma base: minúsculas, sin tildes ni ñ, empezando y terminando en letra. Otra escritura no coincidiría nunca.
- Una palabra común dentro de una contraseña más larga se acepta, y las secuencias como `1234` no se rechazan por sí solas.

## Correos desechables

El registro bloquea siete dominios y la lista no se amplía: frena los más conocidos, no pretende cubrirlos todos.
