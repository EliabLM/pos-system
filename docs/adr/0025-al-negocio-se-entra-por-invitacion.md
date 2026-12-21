# A un negocio solo se entra por invitación, y su enlace es el secreto

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #20, #89, #93, #356, #402, #408 y #414; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `invitations.ts` y `audit-queries.ts` en `packages/core/src/adapters/prisma/`, y `options.ts`, `auth.ts` y `member-guard.ts` en `packages/core/src/adapters/auth/`.

Quien crea el negocio queda como propietario ([0028](./0028-las-organizaciones-se-crean-de-una-en-una.md)). Los demás entran por su invitación, como administradores de una tienda. Las invitaciones son del plugin `organization` de Better Auth, y de él se usa solo eso:

- Por HTTP solo existe aceptar una invitación. Crearla y cancelarla se llama desde el servidor, después de comprobar que el actor es el propietario. Cualquier otro endpoint del plugin responde 404, para que nadie entre, cree ni cambie de organización por otro camino.
- La configuración del plugin declara `organization.email` para que la comprobación de esquema de Better Auth conozca la columna. Nunca es una entrada (`input: false`).
- Los miembros, los roles y la organización los editan los casos de uso del núcleo. El plugin no conoce el borrado lógico: para él una membresía borrada todavía es de un miembro, y al propietario se le dice que restaure a esa persona.

## El id es el secreto

No hay servicio de correo. El propietario copia un enlace que lleva el id de la invitación, un UUID v4 que genera la base, y quien lo abre debe entrar con el correo invitado, que no se verifica. Por eso:

- la lista de pendientes no se pagina: un cursor pondría el id en una URL, que queda en el registro. El plugin no deja pasar de 100 pendientes;
- la API entrega el enlace armado (`url`, con `WEB_URL`) solo al propietario, y la app lo copia o lo comparte sin abrirlo ni registrarlo (#648);
- la auditoría no entrega `targetId` ni los valores crudos a quien la lee;
- los registros de la API lo ocultan ([0008](./0008-los-registros-de-la-api-no-guardan-secretos.md)).

## Las reglas de la membresía van en su escritura

Los hooks del plugin corren antes o después de crear la membresía, nunca en la misma transacción. Entre medias la persona puede recibir una baja, o la tienda desactivarse. Por eso `withMembershipRules` intercepta esa escritura, bloquea las filas de la persona y de la tienda, y las comprueba ahí. La membresía nace con la tienda de la invitación: la última aceptada de ese correo, que el plugin marca justo antes.

Si la regla falla, el plugin devuelve la invitación a pendiente. La respuesta es un 409 con el formato de la API ([0007](./0007-un-solo-formato-de-error-en-la-api.md)) que conserva el `message` que leen los clientes de Better Auth.

Una invitación sin tienda, o con la tienda de otra organización, deja la membresía sin tienda. Las que no llevan tienda son anteriores a #89.

## Volver a invitar

El plugin cancela la pendiente que encuentra y después crea la nueva. De ahí salen dos trabajos que parecen sobrar:

- `cancelOlderInvitations` deja solo la más nueva: dos peticiones a la vez no se ven entre sí y quedarían las dos.
- `auditReplacedInvitations` anota las canceladas, porque el plugin no deja rastro. Corre también si crear la nueva falló, y bajo un bloqueo por organización y correo para no anotar la misma dos veces.

## La página del enlace en la web

Ampliado en la limpieza de comentarios (#434, spec #424).

- `/invitacion/<id>` es pública: la persona invitada puede no tener cuenta.
- Solo muestra una invitación pendiente, sin vencer y de una organización activa. Revocada, aceptada, vencida o desconocida se ven igual. Aceptar pasa por Better Auth, que lo vuelve a comprobar.
- No anuncia una tienda desactivada o borrada (#93). Aceptar esa invitación responde 409: hace falta una nueva con otra tienda.
- Después de entrar o registrarse, los formularios solo vuelven a `/invitacion/<uuid>`: cualquier otro valor se ignora, para no redirigir a una URL libre.

